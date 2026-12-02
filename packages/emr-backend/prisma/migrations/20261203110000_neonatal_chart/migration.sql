ALTER TABLE "patients" ADD COLUMN "gestationAtBirthWeeks" DOUBLE PRECISION;

CREATE TABLE "neonatal_observations" (
    "id" TEXT NOT NULL,
    "admissionId" TEXT NOT NULL,
    "recordedById" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "temperature" DOUBLE PRECISION,
    "heartRate" INTEGER,
    "respiratoryRate" INTEGER,
    "spo2" DOUBLE PRECISION,
    "oxygen" TEXT,
    "bloodGlucose" DOUBLE PRECISION,
    "weightG" INTEGER,
    "feedType" TEXT,
    "feedVolumeMl" DOUBLE PRECISION,
    "ivFluidMl" DOUBLE PRECISION,
    "vomitAspirate" TEXT,
    "urine" BOOLEAN,
    "stool" TEXT,
    "jaundice" TEXT,
    "apnoea" BOOLEAN,
    "phototherapy" BOOLEAN,
    "cotOrIncubator" TEXT,
    "notes" TEXT,
    CONSTRAINT "neonatal_observations_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "neonatal_observations_admissionId_recordedAt_idx" ON "neonatal_observations"("admissionId", "recordedAt");
ALTER TABLE "neonatal_observations" ADD CONSTRAINT "neonatal_observations_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "admissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "neonatal_observations" ADD CONSTRAINT "neonatal_observations_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "bilirubin_measurements" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "admissionId" TEXT,
    "recordedById" TEXT NOT NULL,
    "measuredAt" TIMESTAMP(3) NOT NULL,
    "valueUmolL" DOUBLE PRECISION NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'SERUM',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "bilirubin_measurements_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "bilirubin_measurements_patientId_measuredAt_idx" ON "bilirubin_measurements"("patientId", "measuredAt");
ALTER TABLE "bilirubin_measurements" ADD CONSTRAINT "bilirubin_measurements_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bilirubin_measurements" ADD CONSTRAINT "bilirubin_measurements_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
