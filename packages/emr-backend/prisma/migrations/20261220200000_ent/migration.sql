-- ENT clinic: assessments, audiograms and procedures.
CREATE TABLE "ent_assessments" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "assessedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "complaint" TEXT,
    "history" TEXT,
    "ears" JSONB,
    "nose" JSONB,
    "throat" JSONB,
    "neck" JSONB,
    "diagnosis" TEXT,
    "plan" TEXT,
    "recordedById" TEXT NOT NULL,
    CONSTRAINT "ent_assessments_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "audiograms" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "testedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rightAir" JSONB,
    "rightBone" JSONB,
    "leftAir" JSONB,
    "leftBone" JSONB,
    "tympRight" TEXT,
    "tympLeft" TEXT,
    "rightPta" DOUBLE PRECISION,
    "leftPta" DOUBLE PRECISION,
    "betterEarGrade" TEXT,
    "summary" JSONB,
    "notes" TEXT,
    "recordedById" TEXT NOT NULL,
    CONSTRAINT "audiograms_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ent_procedures" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "performedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "procedure" TEXT NOT NULL,
    "side" TEXT,
    "anaesthesia" TEXT,
    "findings" TEXT,
    "complications" TEXT,
    "notes" TEXT,
    "serviceId" TEXT,
    "invoiceLineId" TEXT,
    "billingNote" TEXT,
    "performedById" TEXT NOT NULL,
    CONSTRAINT "ent_procedures_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ent_assessments_patientId_assessedAt_idx" ON "ent_assessments"("patientId", "assessedAt");
CREATE INDEX "audiograms_patientId_testedAt_idx" ON "audiograms"("patientId", "testedAt");
CREATE INDEX "ent_procedures_patientId_performedAt_idx" ON "ent_procedures"("patientId", "performedAt");
ALTER TABLE "ent_assessments" ADD CONSTRAINT "ent_assessments_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ent_assessments" ADD CONSTRAINT "ent_assessments_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "audiograms" ADD CONSTRAINT "audiograms_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "audiograms" ADD CONSTRAINT "audiograms_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ent_procedures" ADD CONSTRAINT "ent_procedures_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ent_procedures" ADD CONSTRAINT "ent_procedures_performedById_fkey" FOREIGN KEY ("performedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
