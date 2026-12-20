import { deliveryEncounter } from "../services/deliveryBilling";
import { Router, Request, Response } from "express";
import prisma from "../lib/prisma";
import { closeFertilityRecordsFor } from "../lib/fertilityAutoClose";
import { authenticate, authorize } from "../middleware/authMiddleware";
import { wsManager } from "../lib/wsManager";
import { notifyRoles } from "../lib/notify";
import { NotificationType, UserRole } from "@emr/shared";
import { evaluateAlerts } from "../utils/labourAlertEngine";
import { generateInvoiceNumber } from "../services/numberService";
import { chargeDeferredAccount, autoDeductFamilyAccountBalance, withBillingPaymentType } from "../services/invoiceService";

import { cloudMode } from "../lib/tenant";
const router = Router();
// Cloud admissions become ACTIVE only when nursing has assigned a ward and bed.
const initialStayStatus = cloudMode ? "PENDING_BED_ASSIGNMENT" : "ACTIVE";

// 1. Admit patient to Labour Ward (Create record)
router.post("/records", authenticate, authorize(UserRole.DOCTOR, UserRole.NURSE), async (req: Request, res: Response) => {
  try {
    const data = req.body;
    const user = (req as any).user;

    if (!data.patientId) return res.status(400).json({ error: "patientId is required" });
    const patient = await prisma.patient.findUnique({ where: { id: data.patientId }, select: { gender: true } });
    if (!patient) return res.status(404).json({ error: "Patient not found" });
    if (patient.gender !== "FEMALE") {
      return res.status(400).json({ error: "Labour ward admission can only be created for a female patient" });
    }

    // Link this labour episode to the mother's inpatient chart, even at sites
    // without a ward named Maternity. Never change an occupied bed on guide entry.
    const newRecord = await prisma.$transaction(async tx => {
      const open = await tx.admission.findMany({
        where: { patientId: data.patientId, status: { not: "DISCHARGED" } },
      });
      if (open.length > 1) throw new Error("Resolve multiple open admissions before starting labour.");
      if (await tx.labourRecord.findFirst({where:{patientId:data.patientId,status:"ACTIVE"}}))
        throw new Error("This patient already has an active labour guide.");
      let admission = open[0];
      if (!admission) {
        const ward = await tx.ward.findFirst({where:{name:{contains:"Maternity",mode:"insensitive"}}});
        const encounter = await tx.encounter.create({data:{
          patientId:data.patientId, doctorId:user.id, type:"INPATIENT",
          status:"SUBMITTED", consultationType:"Labour Admission"
        }});
        admission = await tx.admission.create({data:{
          patientId:data.patientId, encounterId:encounter.id, wardId:ward?.id ?? null,
          admittedById:user.id, status:initialStayStatus, admissionType:"Emergency", admissionDiagnosis:"Labour"
        }});
      }
      return tx.labourRecord.create({data:{
        ...data, status:"ACTIVE", deliveryTime:null, createdById:user.id,
        admissionId:admission.id, previousWardId:admission.wardId, previousBedId:admission.bedId
      }});
    }, {isolationLevel:"Serializable"});

    // Clear patient from active queues
    await prisma.visit.updateMany({
      where: {
        patientId: data.patientId,
        status: {
          notIn: ["COMPLETED", "CANCELLED"]
        }
      },
      data: {
        status: "COMPLETED",
        checkedOutAt: new Date()
      }
    });
    
    // Notify clients to refresh queues
    wsManager.broadcast(NotificationType.QUEUE_UPDATE, { action: "QUEUE_CLEARED", patientId: data.patientId });

    await notifyRoles(
      [UserRole.NURSE, UserRole.DOCTOR],
      NotificationType.LABOUR_UPDATE,
      "New Labour Ward Admission",
      "A new patient has been admitted to the Labour Ward.",
      { action: "NEW_LABOUR_RECORD", recordId: newRecord.id }
    );
    res.status(201).json(newRecord);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// 13. Get all active labour patients (Dashboard)
router.get("/active", authenticate, async (req: Request, res: Response) => {
  try {
    const activeRecords = await prisma.labourRecord.findMany({
      where: { status: "ACTIVE" },
      orderBy: { createdAt: "desc" },
      include: {
        patient: true,
        observations: {
          orderBy: { observationTime: 'desc' },
          take: 1,
        },
        alertLogs: {
          where: { acknowledgedAt: null },
        }
      },
    });

    res.json(activeRecords);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Older guides have no foreign key. Never link a later readmission or guess between stays.
async function resolveStay<T extends {patientId:string;deliveryTime:Date|null;admission:unknown}>(row:T) {
  if (row.admission || !row.deliveryTime) return row;
  const stays = await prisma.admission.findMany({
    where:{patientId:row.patientId,createdAt:{lte:row.deliveryTime},
      OR:[{dischargeDate:null},{dischargeDate:{gte:row.deliveryTime}}]},
    take:2,select:{id:true,status:true,dischargeDate:true,wardId:true,ward:{select:{name:true}},bed:{select:{bedNo:true}}}
  });
  return stays.length===1 ? {...row,admission:stays[0]} : row;
}

// The admission remains the source of truth after delivery. Never copy or delete it.
router.get("/history/:patientId", authenticate, authorize(UserRole.DOCTOR,UserRole.NURSE,UserRole.ADMIN), async(req,res,next)=>{
  try {
    const patientId=req.params.patientId as string;
    const [guides,stays]=await Promise.all([
      prisma.labourRecord.findMany({where:{patientId},orderBy:{createdAt:"desc"},
        select:{id:true,patientId:true,admissionId:true,createdAt:true,guideNumber:true,status:true,deliveryTime:true}}),
      prisma.admission.findMany({where:{patientId},orderBy:{admissionDate:"desc"},
        select:{id:true,createdAt:true,status:true,admissionDate:true,dischargeDate:true,ward:{select:{name:true}}}})
    ]);
    const deliveries=guides.map(g=>{
      const time=g.deliveryTime;
      const matches=g.admissionId ? stays.filter(a=>a.id===g.admissionId) :
        time ? stays.filter(a=>a.createdAt<=time && (!a.dischargeDate || a.dischargeDate>=time)) : [];
      return {...g,admissionId:matches.length===1?matches[0].id:null};
    });
    res.json({guides:deliveries,stays});
  }catch(err){next(err)}
});

router.get("/history/:patientId/stays/:id",authenticate,authorize(UserRole.DOCTOR,UserRole.NURSE,UserRole.ADMIN),async(req,res,next)=>{
  try{
    const patientId=req.params.patientId as string;
    const stay=await prisma.admission.findFirst({
      where:{patientId,id:req.params.id as string},
      include:{ward:{select:{name:true}},
        progressNotes:{where:{patientId,status:{in:["SUBMITTED","LOCKED"]}},orderBy:{createdAt:"desc"},
          select:{id:true,createdAt:true,consultationType:true,consultationPlace:true,historyOfPresentingComplaint:true,
            presentingComplaints:true,intervalEvents:true,problemList:true,managementPlan:true,doctor:{select:{firstName:true,lastName:true}}}},
        inpatientVitals:{orderBy:{recordedAt:"desc"}}
      }
    });
    if(!stay){res.status(404).json({error:"Admission not found"});return}
    const prescriptions=await prisma.prescription.findMany({
      where:{patientId,encounter:{status:{in:["SUBMITTED","LOCKED"]}},OR:[{encounterId:stay.encounterId},{encounter:{admissionId:stay.id}}]},
      orderBy:{createdAt:"desc"},include:{lines:true}
    });
    res.json({...stay,prescriptions});
  }catch(err){next(err)}
});
router.get("/postnatal", authenticate, authorize(UserRole.DOCTOR, UserRole.NURSE), async (req, res, next) => {
  try {
    const search = String(req.query.q || "").trim().slice(0,100);
    const page = Math.max(0, Math.min(100000, parseInt(String(req.query.page),10)||0));
    const items:any[]=[];
    let remaining=page*25;
    // Exclude linked discharges in SQL. Resolve legacy records before counting page slots.
    for(let offset=0;items.length<26;offset+=50){
    const rows = await prisma.labourRecord.findMany({
      where: {status:"DELIVERED",OR:[{admissionId:null},{admission:{is:{status:{not:"DISCHARGED"},dischargeDate:null}}}], ...(search ? {patient:{AND:search.split(/\s+/).map(word=>({OR:[
        {firstName:{contains:word,mode:"insensitive" as const}},
        {lastName:{contains:word,mode:"insensitive" as const}},
        {hospitalNumber:{contains:word,mode:"insensitive" as const}}
      ]}))}} : {})},
      orderBy:[{deliveryTime:"desc"},{id:"desc"}],skip:offset,take:50,
      select:{id:true,patientId:true,deliveryTime:true,
        patient:{select:{firstName:true,lastName:true,hospitalNumber:true}},
        admission:{select:{id:true,status:true,dischargeDate:true,ward:{select:{name:true}},bed:{select:{bedNo:true}}}}}
    });
    for(const row of await Promise.all(rows.map(resolveStay))){
      if(row.admission?.status==="DISCHARGED" || row.admission?.dischargeDate) continue;
      if(remaining>0){remaining--;continue}
      items.push(row);
      if(items.length===26)break;
    }
    if(rows.length<50)break;
    }
    res.json({items:items.slice(0,25),more:items.length>25});
  } catch(e){next(e)}
});

// 2. Get all records for a patient
router.get("/records/patient/:patientId", authenticate, async (req: Request, res: Response) => {
  try {
    const records = await prisma.labourRecord.findMany({
      where: { patientId: req.params.patientId as string },
      orderBy: { createdAt: 'desc' },
    });
    res.json(records);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Get single labour record
router.get("/records/:labourId", authenticate, async (req: Request, res: Response) => {
  try {
    const record = await prisma.labourRecord.findUnique({
      where: { id: req.params.labourId as string },
      include: {
        patient: true,
        observations: {
          orderBy: { observationTime: 'asc' },
        },
        alertLogs: {
          orderBy: { triggeredAt: 'asc' },
        },
        deliveryOutcomes: true,
        admission:{select:{id:true,status:true,dischargeDate:true,wardId:true,ward:{select:{name:true}},bed:{select:{bedNo:true}}}},
      },
    });
    if (!record) return res.status(404).json({ error: "Not found" });
    res.json(record.status==="DELIVERED" ? await resolveStay(record) : record);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Update labour record
router.put("/records/:labourId", authenticate, async (req: Request, res: Response) => {
  try {
    const { parity, romType, romDate, romTime, riskFactors, wardBed, attendingDoctorId, attendingMidwifeId } = req.body;
    const updated = await prisma.labourRecord.update({
      where: { id: req.params.labourId as string, status:"ACTIVE" },
      data: { parity, romType, romDate, romTime, riskFactors, wardBed, attendingDoctorId, attendingMidwifeId },
    });
    // Deliberately WS-only, not persisted via notifyRoles — this (and the other
    // LABOUR_UPDATE/QUEUE_UPDATE `action:`-only broadcasts in this file) are live
    // board-refresh pings for staff actively viewing the labour ward/queue, not
    // "you have mail" items. Persisting every observation/record update as a bell
    // notification would spam labour ward staff with dozens of entries per active
    // case. The INVOICE_GENERATED broadcast above IS persisted (via notifyRoles)
    // since a delivery bill is a genuine actionable item for billing staff.
    wsManager.broadcast(NotificationType.LABOUR_UPDATE, { action: "UPDATE_LABOUR_RECORD", recordId: updated.id });
    res.json(updated);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// 5. Add new observation
router.post("/records/:labourId/observations", authenticate, async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const labourId = req.params.labourId;
    const obsData = req.body;

    const record = await prisma.labourRecord.findUnique({
      where: { id: labourId as string },
      include: { observations: { orderBy: { observationTime: 'asc' } } },
    });

    if (!record) return res.status(404).json({ error: "Labour record not found" });

    if (record.status !== "ACTIVE") return res.status(409).json({error:"Labour guide closed"});
    // evaluate alerts before saving
    const triggeredAlerts = evaluateAlerts(obsData, record.observations, record.activeLabourDiagnosisTime);

    const newObs = await prisma.labourObservation.create({
      data: {
        ...obsData,
        labourRecordId: labourId,
        recordedById: user.id,
        alertsTriggered: triggeredAlerts,
        alertActioned: triggeredAlerts.length === 0, // auto-action if no alerts
      },
    });

    // Write to alert log
    if (triggeredAlerts.length > 0) {
      await prisma.labourAlertLog.createMany({
        data: triggeredAlerts.map(alert => ({
          labourRecordId: labourId as string,
          observationId: newObs.id,
          alertCode: alert.alertCode,
          alertDescription: alert.alertDescription,
          parameter: alert.parameter,
          observedValue: alert.observedValue,
          alertThreshold: alert.alertThreshold,
        })),
      });
    }

    wsManager.broadcast(NotificationType.LABOUR_UPDATE, { action: "NEW_OBSERVATION", recordId: labourId, observationId: newObs.id });
    res.status(201).json({ observation: newObs, alerts: triggeredAlerts });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// 8. Document action on alert
router.post("/alerts/:observationId/action", authenticate, async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const observationId = req.params.observationId;
    const actionData = req.body;

    // Update the observation as actioned
    const updatedObs = await prisma.labourObservation.update({
      where: { id: observationId as string },
      data: {
        alertActioned: true,
        alertActionNotes: actionData.notes || actionData.actionTaken,
        alertActionedById: user.id,
        alertActionedAt: new Date(),
      },
    });

    // Update the individual alert logs for this observation
    await prisma.labourAlertLog.updateMany({
      where: { observationId: observationId as string },
      data: {
        acknowledgedById: user.id,
        acknowledgedAt: new Date(),
        actionTaken: actionData.actionTaken,
        escalatedToDoctor: actionData.escalatedToDoctor || false,
      },
    });

    wsManager.broadcast(NotificationType.LABOUR_UPDATE, { action: "ALERT_ACTIONED", recordId: updatedObs.labourRecordId });
    res.json(updatedObs);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// 10. Record Delivery
router.post("/delivery", authenticate, authorize(UserRole.DOCTOR, UserRole.NURSE), async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const { labourRecordId, patientId, motherLastName, deliveries } = req.body;
    
    if (!deliveries || !Array.isArray(deliveries) || deliveries.length === 0) {
      return res.status(400).json({ error: "At least one delivery outcome is required." });
    }

    if (!labourRecordId || !patientId) return res.status(400).json({error:"Patient and guide required"});
    const result = await prisma.$transaction(async tx => {
      const guide = await tx.labourRecord.findFirst({where:{id:labourRecordId,patientId,status:"ACTIVE"}});
      if (!guide) return null;
      // Older guides did not store admissionId. Only attach an unambiguous current stay.
      let admissionId = guide.admissionId;
      if (!admissionId) {
        const stays = await tx.admission.findMany({where:{patientId,status:{not:"DISCHARGED"}}});
        if (stays.length === 1) admissionId = stays[0].id;
        if (!stays.length && !await tx.admission.findFirst({where:{patientId,dischargeDate:{gte:guide.createdAt}}})) {
          const encounter = await tx.encounter.create({data:{patientId,doctorId:user.id,type:"INPATIENT",status:"SUBMITTED",consultationType:"Labour Admission"}});
          const stay = await tx.admission.create({data:{patientId,encounterId:encounter.id,admittedById:user.id, status:initialStayStatus,admissionType:"Emergency",admissionDiagnosis:"Postnatal care"}});
          admissionId=stay.id;
        }
      }
      const claimed = await tx.labourRecord.updateMany({where:{id:labourRecordId,patientId,status:"ACTIVE"},
        data:{status:"DELIVERED",deliveryTime:new Date(),admissionId}});
      if (!claimed.count) throw new Error("Delivery already recorded");
      if (guide.ancBookingId) await tx.ancBooking.update({where:{id:guide.ancBookingId},data:{status:"DELIVERED"}});
      const createdDeliveries: any[] = [];

    // The mother becomes each baby's parent/guardian (linked record + next of kin).
    const mother = patientId
      ? await tx.patient.findUnique({ where: { id: patientId }, select: { id: true, firstName: true, lastName: true, phone: true } })
      : null;

    for (const deliveryData of deliveries) {
      const { serviceId: _serviceId, ...restDeliveryData } = deliveryData;
      
      // Auto-create baby patient if required
      let babyPatientId = null;
      if (restDeliveryData.babyOutcome !== "Stillbirth (Macerated)" && restDeliveryData.babyOutcome !== "Stillbirth (Fresh)") {
        const baby = await tx.patient.create({
          data: {
            hospitalNumber: `BABY-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            // Born here: the date of birth is the delivery time (starts the baby's
            // immunisation schedule and paediatric age-based care).
            dob: restDeliveryData.deliveryDatetime ? new Date(restDeliveryData.deliveryDatetime) : new Date(),
            ...(mother
              ? {
                  guardianPatientId: mother.id,
                  nextOfKinFirstName: mother.firstName,
                  nextOfKinLastName: mother.lastName,
                  nextOfKinPhone: mother.phone,
                  nextOfKinRelationship: "Mother",
                  phone: mother.phone,
                }
              : {}),
            firstName: "Baby of",
            lastName: motherLastName || "Unknown",
            gender: restDeliveryData.babySex === "Male" ? "MALE" : restDeliveryData.babySex === "Female" ? "FEMALE" : "OTHER",
            registeredById: user.id,
          }
        });
        babyPatientId = baby.id;
      }

      const delivery = await tx.labourDeliveryOutcome.create({
        data: {
          ...restDeliveryData,
          labourRecordId,
          babyPatientId,
          deliveredById: user.id,
        },
      });

      createdDeliveries.push(delivery);
    }

      return {createdDeliveries,admissionId};
    }, {isolationLevel:"Serializable"});
    if (!result) return res.status(409).json({error:"Guide closed or patient mismatch"});
    await closeFertilityRecordsFor(patientId, "Delivered");
    // An active theater case already bills the surgery for this labour (see theaterController's
    // POST /cases), so the delivery must not add a second procedure charge on top of it.
    const hasActiveTheaterCase = !!(await prisma.theaterCase.findFirst({
      where: { labourRecordId, status: { not: "CANCELLED" } },
      select: { id: true },
    }));

    // One delivery is one billable procedure, however many babies it produced —
    // the form sends the same serviceId on every baby's entry, so bill it once.
    const serviceId = deliveries.find((d: any) => d.serviceId)?.serviceId;

    // --- Auto Generate Bill for the Delivery (once, not per baby) ---
    try {
      const rawPatient = await prisma.patient.findUnique({ where: { id: patientId } });
      // Bill under the family-resolved type (see getBillingPaymentType).
      const patient = rawPatient ? await withBillingPaymentType(rawPatient) : null;
      if (patient && serviceId && !hasActiveTheaterCase) {
        let service = await prisma.service.findUnique({
          where: { id: serviceId }
        });
        
        if (service) {
          const price = service.price;
          const invoiceNo = await generateInvoiceNumber();

          // See invoiceService.ts's generateInvoiceForEncounter for why FAMILY_DEFERRED
          // (but not CORPORATE_DEFERRED) auto-clears, and chargeDeferredAccount for how
          // both pool spending onto the family/org's shared balance, not the patient's.
          const isFamilyDeferred = patient.paymentType === "FAMILY_DEFERRED";
          const isDeferredType = isFamilyDeferred || patient.paymentType === "CORPORATE_DEFERRED";

          const newInvoice = await prisma.$transaction(async tx => {
            const encounterId = await deliveryEncounter(tx, patientId, result.admissionId, user.id);
            return tx.invoice.create({
            data: {
              invoiceNo,
              encounterId,
              patientId: patient.id,
              status: "DRAFT",
              paymentType: patient.paymentType,
              totalAmount: price,
              netAmount: price,
              balanceDue: price,
              isClearedToQueue: isFamilyDeferred,
              isClearedForInpatient: isFamilyDeferred,
              lines: {
                create: [
                  {
                    description: service.name,
                    quantity: 1,
                    unitPrice: price,
                    totalPrice: price,
                    serviceId: service.id,
                    approvalStatus: patient.paymentType === "INSURANCE" ? "PENDING" : "APPROVED"
                  }
                ]
              }
            }
            });
          }, {isolationLevel:"Serializable"});

          if (isDeferredType) {
            await chargeDeferredAccount(patient, Number(price), {
              invoiceId: newInvoice.id,
              processedById: user.id,
              notes: `Invoice ${newInvoice.invoiceNo}`,
            });
          }
          await autoDeductFamilyAccountBalance(patient, Number(price), {
            invoiceId: newInvoice.id,
            processedById: user.id,
            notes: `Invoice ${newInvoice.invoiceNo}`,
          });

          // Previously broadcast with no targetRoles (despite the "to cashier"
          // comment, so it went to every connected role) and WS-only (lost
          // entirely for a cashier not connected at that instant). Targeting
          // matches invoiceService.ts's generateInvoiceForEncounter convention.
          const targetRoles = (patient.paymentType === "INSURANCE" || patient.paymentType === "CORPORATE_DEFERRED")
            ? [UserRole.RECEPTIONIST, UserRole.ACCOUNTANT]
            : [UserRole.CASHIER, UserRole.ACCOUNTANT];
          await notifyRoles(
            targetRoles,
            NotificationType.INVOICE_GENERATED,
            "Delivery Bill Generated",
            `New Delivery Bill generated for ${patient.firstName} ${patient.lastName}`,
            { invoiceId: newInvoice.id }
          );
        }
      }
    } catch (billingErr) {
      console.error("Failed to generate delivery bill:", billingErr);
    }

    wsManager.broadcast(NotificationType.LABOUR_UPDATE, { action: "DELIVERY_RECORDED", recordId: labourRecordId });
    res.status(201).json(result.createdDeliveries);
  } catch (err: any) {
    console.error(err);
    res.status(400).json({ error: err.message });
  }
});

// 15. Start new Guide
router.post("/records/:labourId/new-guide", authenticate, async (req: Request, res: Response) => {
  try {
    const record = await prisma.labourRecord.findUnique({ where: { id: req.params.labourId as string } });
    if (!record) return res.status(404).json({ error: "Not found" });

    if (record.status !== "ACTIVE") return res.status(409).json({error:"Labour guide closed"});
    // Exclude unique properties before copy
    const { id, createdAt, updatedAt, guideNumber, status, deliveryTime, ...rest } = record;

    const newRecord = await prisma.labourRecord.create({
      data: {
        ...rest,
        guideNumber: guideNumber + 1,
      }
    });

    wsManager.broadcast(NotificationType.LABOUR_UPDATE, { action: "NEW_GUIDE", recordId: newRecord.id });
    res.status(201).json(newRecord);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
