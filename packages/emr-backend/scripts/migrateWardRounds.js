const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  console.log("Starting WardRound to Encounter migration...");

  const wardRounds = await prisma.wardRound.findMany({
    include: {
      encounter: true, // The parent admission encounter
    }
  });

  console.log(`Found ${wardRounds.length} WardRounds to migrate.`);

  for (const wr of wardRounds) {
    // Find the admission this ward round belongs to
    const admission = await prisma.admission.findFirst({
      where: { encounterId: wr.encounterId }
    });

    if (!admission) {
      console.warn(`WARNING: WardRound ${wr.id} has no matching admission for encounter ${wr.encounterId}`);
    }

    const patientId = admission ? admission.patientId : wr.encounter.patientId;

    // Merge clinicalSummary, assessment, and plan into managementPlan
    let managementPlan = "";
    if (wr.clinicalSummary) managementPlan += `Clinical Summary:\n${wr.clinicalSummary}\n\n`;
    if (wr.assessment) managementPlan += `Assessment:\n${wr.assessment}\n\n`;
    if (wr.plan) managementPlan += `Plan:\n${wr.plan}`;
    managementPlan = managementPlan.trim() || null;

    // General appearance and vital signs mapping
    let generalExamination = {};
    if (wr.generalAppearance) generalExamination.appearance = wr.generalAppearance;
    if (wr.vitalSigns) generalExamination.vitals = wr.vitalSigns;
    if (Object.keys(generalExamination).length === 0) generalExamination = null;

    const newEncounter = await prisma.encounter.create({
      data: {
        patientId,
        admissionId: admission ? admission.id : null,
        doctorId: wr.doctorId,
        createdById: wr.doctorId,
        type: "INPATIENT",
        status: wr.status,
        consultationPlace: "INPATIENT_WARD",
        consultationType: wr.reviewType,
        consultant: wr.consultant,
        historyOfPresentingComplaint: wr.intervalHistory,
        presentingComplaints: wr.currentSymptoms ? wr.currentSymptoms : undefined,
        fluidBalance: wr.fluidBalance,
        intervalEvents: wr.intervalEvents,
        reviewOfSystems: wr.reviewOfSystems ? wr.reviewOfSystems : undefined,
        generalExamination: generalExamination ? generalExamination : undefined,
        cardiovascularExam: wr.cardiovascularExam ? wr.cardiovascularExam : undefined,
        respiratoryExam: wr.respiratoryExam ? wr.respiratoryExam : undefined,
        abdominalExam: wr.abdominalExam ? wr.abdominalExam : undefined,
        neurologicalExam: wr.neurologicalExam ? wr.neurologicalExam : undefined,
        musculoskeletalExam: wr.musculoskeletalExam ? wr.musculoskeletalExam : undefined,
        obGynExam: wr.obGynExam ? wr.obGynExam : undefined,
        problemList: wr.problemList ? wr.problemList : undefined,
        managementPlan: managementPlan,
        procedures: wr.procedures ? wr.procedures : undefined,
        createdAt: wr.createdAt,
        updatedAt: wr.updatedAt,
        submittedAt: wr.status === "SUBMITTED" || wr.status === "LOCKED" ? wr.updatedAt : null,
      }
    });

    console.log(`Migrated WardRound ${wr.id} -> Encounter ${newEncounter.id}`);
  }

  console.log("Migration complete!");
}

main()
  .catch(e => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
