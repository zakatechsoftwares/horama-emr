import { Router, Response } from "express";
import prisma from "../lib/prisma";
import { authenticate, authorize, AuthRequest } from "../middleware/authMiddleware";
import { UserRole } from "@emr/shared";

import {randomUUID} from "node:crypto";

function visible(row:any) {
  return {...row,thumbprintImage:null,fingerprintStatus:row.thumbprintImage==="DEMO_ONLY"?"DEMO":row.thumbprintImage?"LEGACY":null};
}
const router = Router();
router.use(authenticate);
router.get("/capture/readiness",authorize(UserRole.DOCTOR,UserRole.ADMIN),(_req,res)=>{
  res.set("Cache-Control","no-store").json({ready:true});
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
        if (!biometric || consentGiven!==true || !witnessName?.trim() || thumbprintImage!=="DEMO_ONLY" || signatureImage || witnessSignatureImage) {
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
        data.thumbprintImage="DEMO_ONLY";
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
      return res.status(400).json({error:"Sample only accepts a demo marker on new consent."});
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
