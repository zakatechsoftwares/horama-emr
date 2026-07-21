import { Router, Request, Response } from "express";
import { PrismaClient } from "@prisma/client";
import { authenticate } from "../middleware/authMiddleware";
import { wsManager } from "../lib/wsManager";
import { NotificationType } from "@emr/shared";
import { evaluateAlerts } from "../utils/labourAlertEngine";
import { generateInvoiceNumber } from "../services/numberService";

const prisma = new PrismaClient();
const router = Router();

// 1. Admit patient to Labour Ward (Create record)
router.post("/records", authenticate, async (req: Request, res: Response) => {
  try {
    const data = req.body;
    const user = (req as any).user;

    const newRecord = await prisma.labourRecord.create({
      data: {
        ...data,
        createdById: user.id,
      },
    });

    // Synchronize with Inpatient Module: Move or admit to Maternity Ward
    const maternityWard = await prisma.ward.findFirst({ where: { name: { contains: "Maternity", mode: "insensitive" } } }) 
                       || await prisma.ward.findFirst({ where: { name: { contains: "Female", mode: "insensitive" } } });
    
    if (maternityWard) {
      const activeAdmission = await prisma.admission.findFirst({
        where: { patientId: data.patientId, status: "ACTIVE" }
      });

      if (activeAdmission) {
        // Save previous ward and bed to labour record
        await prisma.labourRecord.update({
          where: { id: newRecord.id },
          data: {
            previousWardId: activeAdmission.wardId,
            previousBedId: activeAdmission.bedId
          }
        });

        // Transfer existing admission to maternity ward
        await prisma.admission.update({
          where: { id: activeAdmission.id },
          data: { wardId: maternityWard.id }
        });
      } else {
        // Create new encounter and admission
        const encounter = await prisma.encounter.create({
          data: {
            patientId: data.patientId,
            doctorId: user.id,
            type: "INPATIENT",
            status: "SUBMITTED",
            consultationType: "Labour Admission",
          }
        });

        await prisma.admission.create({
          data: {
            patientId: data.patientId,
            encounterId: encounter.id,
            wardId: maternityWard.id,
            admittedById: user.id,
            status: "ACTIVE",
            admissionType: "Emergency",
            admissionDiagnosis: "Labour"
          }
        });
      }
    }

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

    wsManager.broadcast(NotificationType.LABOUR_UPDATE, { action: "NEW_LABOUR_RECORD", recordId: newRecord.id });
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
        deliveryOutcome: true,
      },
    });
    if (!record) return res.status(404).json({ error: "Not found" });
    res.json(record);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Update labour record
router.put("/records/:labourId", authenticate, async (req: Request, res: Response) => {
  try {
    const updated = await prisma.labourRecord.update({
      where: { id: req.params.labourId as string },
      data: req.body,
    });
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
router.post("/delivery", authenticate, async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const data = req.body;
    
    // Auto-create baby patient if required
    let babyPatientId = null;
    if (data.babyOutcome !== "Stillbirth (Macerated)") {
      // Very basic patient creation for the baby
      const baby = await prisma.patient.create({
        data: {
          hospitalNumber: `BABY-${Date.now()}`,
          firstName: "Baby of",
          lastName: data.motherLastName || "Unknown",
          gender: data.babySex === "Male" ? "MALE" : data.babySex === "Female" ? "FEMALE" : "OTHER",
          registeredById: user.id,
        }
      });
      babyPatientId = baby.id;
    }

    const { motherLastName, serviceId, patientId, ...deliveryData } = data; // strip auxiliary fields

    const delivery = await prisma.labourDeliveryOutcome.create({
      data: {
        ...deliveryData,
        babyPatientId,
        deliveredById: user.id,
      },
    });

    // Update labour record status
    const updatedLabourRecord = await prisma.labourRecord.update({
      where: { id: data.labourRecordId },
      data: { status: "DELIVERED", deliveryTime: new Date() },
    });

    if (updatedLabourRecord.ancBookingId) {
      await prisma.ancBooking.update({
        where: { id: updatedLabourRecord.ancBookingId },
        data: { status: "DELIVERED" }
      });
    }

    // Transfer patient back to previous ward if applicable
    if (updatedLabourRecord.previousWardId) {
      const activeAdmission = await prisma.admission.findFirst({
        where: { patientId: data.patientId, status: "ACTIVE" }
      });
      
      if (activeAdmission) {
        await prisma.admission.update({
          where: { id: activeAdmission.id },
          data: {
            wardId: updatedLabourRecord.previousWardId,
            bedId: updatedLabourRecord.previousBedId // This might result in a conflict if bed is taken, but standard prisma handles it or requires nurse to reassign if it fails
          }
        }).catch((err) => {
          // If bed is already occupied (unique constraint fails), just assign the ward without a bed
          return prisma.admission.update({
            where: { id: activeAdmission.id },
            data: { wardId: updatedLabourRecord.previousWardId, bedId: null }
          });
        });
      }
    }

    // --- Auto Generate Bill for Delivery ---
    try {
      const patient = await prisma.patient.findUnique({ where: { id: data.patientId } });
      if (patient && serviceId) {
        let service = await prisma.service.findUnique({
          where: { id: serviceId }
        });
        
        if (service) {
          const price = service.price;
          const invoiceNo = await generateInvoiceNumber();
  
          const newInvoice = await prisma.invoice.create({
            data: {
              invoiceNo,
              patientId: patient.id,
              status: "DRAFT",
              paymentType: patient.paymentType,
              totalAmount: price,
              netAmount: price,
              balanceDue: price,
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
  
          // Broadcast to cashier
          wsManager.broadcast(NotificationType.INVOICE_GENERATED, {
            message: `New Delivery Bill Generated for ${patient.firstName} ${patient.lastName}`,
            invoiceId: newInvoice.id
          });
        }
      }
    } catch (billingErr) {
      console.error("Failed to generate delivery bill:", billingErr);
    }
    // ----------------------------------------

    wsManager.broadcast(NotificationType.LABOUR_UPDATE, { action: "DELIVERY_RECORDED", recordId: data.labourRecordId });
    res.status(201).json(delivery);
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
