-- CreateTable
CREATE TABLE IF NOT EXISTS "voluson_scans" (
    "id" TEXT NOT NULL,
    "patientHospitalNumber" TEXT,
    "patientName" TEXT,
    "accessionNumber" TEXT,
    "modality" TEXT NOT NULL DEFAULT 'US',
    "filename" TEXT NOT NULL,
    "fileUrl" TEXT NOT NULL,
    "isDicom" BOOLEAN NOT NULL DEFAULT false,
    "biometrics" JSONB,
    "matchedInvestigationId" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "voluson_scans_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "voluson_scans_receivedAt_idx" ON "voluson_scans"("receivedAt");
