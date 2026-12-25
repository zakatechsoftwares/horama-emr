import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

import {randomUUID} from "node:crypto";
import {seal,verified,evidenceReady,openThumbprint} from "../lib/consentEvidence";
import { cloudMode } from "../lib/tenant";
import { setThumbprintEnabled, thumbprintPlanOk, thumbprintSwitchOn, THUMBPRINT_PLAN } from "../lib/thumbprintSetting";
function visible(row:any) {
  const sealed=row.thumbprintImage?.startsWith("fp1:");
  const out={...row,thumbprintImage:null,fingerprintStatus:sealed ?
    (verified(row)?"SEALED":"CHECK_REQUIRED") : row.thumbprintImage?"LEGACY":null};
  // Cloud keeps no signature images; the only image it may hold is a sealed thumbprint.
  return cloudMode ? {...out,signatureImage:null,witnessSignatureImage:null} : out;
}
const router = Router();
router.use(authenticate);
// Cloud: text-only consent, except a sealed thumbprint when the hospital has switched it on.
router.use(async (req, res, next) => {
  if (!cloudMode || !["POST","PATCH","PUT"].includes(req.method) || (req.path || "").startsWith("/capture/")) return next();
  const b=req.body || {};
  if (b.signatureImage || b.witnessSignatureImage || (b.captureMethod && !["UNSIGNED","BIOMETRIC_THUMB"].includes(b.captureMethod))) {
    res.status(403).json({error:"Cloud consent records are text only. Use the printed form for signatures."});
    return;
  }
  // A thumbprint only comes with a new consent recorded by thumbprint, never on its own or in an edit.
  if ((b.thumbprintImage || b.captureMethod === "BIOMETRIC_THUMB") && (req.method !== "POST" || b.captureMethod !== "BIOMETRIC_THUMB")) {
    res.status(403).json({error:"Record a new witnessed consent for fingerprint capture."});
    return;
  }
  if (b.captureMethod === "BIOMETRIC_THUMB" || b.thumbprintImage) {
    try {
      if (!(await thumbprintPlanOk())) { res.status(403).json({error:`Thumbprint consent is part of the ${THUMBPRINT_PLAN} plan.`,code:"PLAN_UPGRADE_REQUIRED",requiredPlan:THUMBPRINT_PLAN}); return; }
      if (!(await thumbprintSwitchOn())) { res.status(403).json({error:"Thumbprint consent is switched off for this hospital. An administrator can switch it on in Settings."}); return; }
    } catch { res.status(503).json({error:"Fingerprint capture is unavailable. Use paper consent."}); return; }
  }
  next();
});
router.get("/capture/readiness",authorize(UserRole.DOCTOR,UserRole.ADMIN),async (_req,res)=>{
  let switchOn=false, planOk=false;
  try { [planOk, switchOn]=await Promise.all([thumbprintPlanOk(), thumbprintSwitchOn()]); } catch { /* treat as off */ }
  const enabled=planOk && switchOn;
  res.set("Cache-Control","no-store").json({ready:enabled && evidenceReady(),enabled,switchOn,planOk,requiredPlan:THUMBPRINT_PLAN,keyReady:evidenceReady()});
});
// Cloud: the hospital's own thumbprint switch (administrators). Off by default.
router.put("/capture/settings",authorize(UserRole.ADMIN),async (req:AuthRequest,res:Response)=>{
  if (!cloudMode) return res.status(404).json({error:"Not available"});
  const enabled=req.body?.thumbprintEnabled;
  if (typeof enabled!=="boolean") return res.status(400).json({error:"thumbprintEnabled must be true or false"});
  if (enabled && !(await thumbprintPlanOk().catch(() => false))) return res.status(403).json({error:`Thumbprint consent is part of the ${THUMBPRINT_PLAN} plan. Upgrade to switch it on.`,code:"PLAN_UPGRADE_REQUIRED",requiredPlan:THUMBPRINT_PLAN});
  if (enabled && !evidenceReady()) return res.status(503).json({error:"Fingerprint encryption isn't set up on the server yet. Please contact Zakatech support."});
  try {
    await setThumbprintEnabled(enabled, req.user!.id);
    return res.json({enabled,keyReady:evidenceReady()});
  } catch (err) {
    console.error("Thumbprint setting error:", err);
    return res.status(500).json({error:"Could not save the setting"});
  }
});

// GET /api/consents/patient/:patientId — list all consents for a patient
router.get("/patient/:patientId", async (req: AuthRequest, res: Response) => {
  try {
    const consents = await prisma.procedureConsent.findMany({
      where: { patientId: req.params.patientId as string },
      orderBy: { createdAt: "desc" },
      include: {
        createdBy: { select: { firstName: true, lastName: true } },
        patient: { select: { firstName: true, lastName: true, hospitalNumber: true, dob: true, dobEstimated: true, gender: true } },
      },
    });
    return res.json(consents.map(visible));
  } catch (err) {
    console.error("Error fetching consents:", err);
    return res.status(500).json({ error: "Failed to fetch consents" });
  }
});

// GET /api/consents/admission/:admissionId
router.get("/admission/:admissionId", async (req: AuthRequest, res: Response) => {
  try {
    const consents = await prisma.procedureConsent.findMany({
      where: { admissionId: req.params.admissionId as string },
      orderBy: { createdAt: "desc" },
      include: {
        createdBy: { select: { firstName: true, lastName: true } },
      },
    });
    return res.json(consents.map(visible));
  } catch (err) {
    return res.status(500).json({ error: "Failed to fetch consents" });
  }
});

// GET /api/consents/:id — single consent
// GET /api/consents/:id/thumbprint — the sealed thumbprint, opened only to print or view the consent
// (owner request, 21 Dec 2026). Clinical staff only; never cached.
router.get("/:id/thumbprint", authorize(UserRole.DOCTOR, UserRole.NURSE, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  try {
    const row = await prisma.procedureConsent.findUnique({ where: { id: req.params.id as string } });
    if (!row || row.captureMethod !== "BIOMETRIC_THUMB" || !row.thumbprintImage?.startsWith("fp1:"))
      return res.status(404).json({ error: "No sealed thumbprint for this consent" });
    const image = openThumbprint(row);
    if (!image) return res.status(409).json({ error: "The thumbprint could not be verified for this consent" });
    res.set("Cache-Control", "no-store, private");
    return res.json({ image });
  } catch (err) {
    console.error("Consent thumbprint error:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/:id", async (req: AuthRequest, res: Response) => {
  try {
    const consent = await prisma.procedureConsent.findUniqueOrThrow({
      where: { id: req.params.id as string },
      include: {
        createdBy: { select: { firstName: true, lastName: true } },
        patient: { select: { firstName: true, lastName: true, hospitalNumber: true, dob: true, dobEstimated: true, gender: true } },
      },
    });
    return res.json(visible(consent));
  } catch (err) {
    return res.status(404).json({ error: "Consent not found" });
  }
});

// POST /api/consents — create consent (DOCTOR or ADMIN)
router.post(
  "/",
  authorize(UserRole.DOCTOR, UserRole.ADMIN),
  async (req: AuthRequest, res: Response) => {
    try {
      const {
        patientId,
        admissionId,
        encounterId,
        procedureName,
        procedureDetails,
        risksAndComplications,
        alternatives,
        patientName,
        relationship,
        witnessName,
        consentGiven,
        consentDate,
        captureMethod,
        signatureImage,
        thumbprintImage,
        witnessSignatureImage,
        anaesthesiaTypes,
      } = req.body;

      if (!patientId || !procedureName || !procedureDetails || !risksAndComplications || !patientName) {
        return res.status(400).json({ error: "Missing required fields: patientId, procedureName, procedureDetails, risksAndComplications, patientName" });
      }

      const biometric=captureMethod==="BIOMETRIC_THUMB";
      if (biometric || thumbprintImage != null) {
        if (!biometric || consentGiven!==true || !witnessName?.trim() || typeof thumbprintImage!=="string" ||
            thumbprintImage.length>1400000 || thumbprintImage.length<100 ||
            !/^data:image\/(?:png;base64,iVBORw0KGgo|bmp;base64,Qk)[a-zA-Z0-9+/]+={0,2}$/.test(thumbprintImage)
            || signatureImage || witnessSignatureImage) {
          return res.status(400).json({error:"A witnessed consent and valid fingerprint are required."});
        }
      }
      const data = {
          id:randomUUID(),
          patientId,
          admissionId: admissionId || null,
          encounterId: encounterId || null,
          procedureName,
          procedureDetails,
          risksAndComplications,
          alternatives: alternatives || null,
          patientName,
          relationship: relationship || null,
          witnessName: witnessName || null,
          consentGiven: consentGiven ?? false,
          consentDate: consentDate ? new Date(consentDate) : new Date(),
          captureMethod: captureMethod || "UNSIGNED",
          signatureImage: signatureImage || null,
          thumbprintImage: null as string|null,
          witnessSignatureImage: witnessSignatureImage || null,
          anaesthesiaTypes: Array.isArray(anaesthesiaTypes) ? anaesthesiaTypes : [],
          createdById: req.user!.id,
      };
      if(biometric){
        try { data.thumbprintImage=seal(data,thumbprintImage); }
        catch {return res.status(503).json({error:"Fingerprint encryption is unavailable. Use paper consent."})}
      }
      const consent = await prisma.procedureConsent.create({
        data,
        include: {
          createdBy: { select: { firstName: true, lastName: true } },
          patient: { select: { firstName: true, lastName: true, hospitalNumber: true, dob: true, dobEstimated: true, gender: true } },
        },
      });

      return res.status(201).json(visible(consent));
    } catch (err) {
      
      return res.status(500).json({ error: "Failed to create consent" });
    }
  }
);

// PATCH /api/consents/:id — update signature/status after save
router.patch("/:id", authorize(UserRole.DOCTOR, UserRole.ADMIN), async (req: AuthRequest, res: Response) => {
  try {
    const { consentGiven, captureMethod, signatureImage, thumbprintImage, witnessName } = req.body;
    if (captureMethod==="BIOMETRIC_THUMB" || thumbprintImage!==undefined)
      return res.status(400).json({error:"Record a new witnessed consent for fingerprint capture."});
    const updated = await prisma.procedureConsent.update({
      where: { id: req.params.id as string, thumbprintImage:null },
      data: {
        consentGiven: consentGiven !== undefined ? consentGiven : undefined,
        captureMethod: captureMethod || undefined,
        signatureImage: signatureImage !== undefined ? signatureImage : undefined,
        thumbprintImage: thumbprintImage !== undefined ? thumbprintImage : undefined,
        witnessName: witnessName !== undefined ? witnessName : undefined,
      },
    });
    return res.json(visible(updated));
  } catch (err) {
    return res.status(409).json({ error: "Cannot update this record. Create a new consent." });
  }
});

export default router;
