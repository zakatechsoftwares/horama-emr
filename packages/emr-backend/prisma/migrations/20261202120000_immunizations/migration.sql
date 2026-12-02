CREATE TABLE "immunizations" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "vaccine" TEXT NOT NULL,
    "dose" TEXT NOT NULL,
    "givenAt" TIMESTAMP(3) NOT NULL,
    "batchNo" TEXT,
    "site" TEXT,
    "notes" TEXT,
    "givenElsewhere" BOOLEAN NOT NULL DEFAULT false,
    "givenById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "immunizations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "immunizations_patientId_code_key" ON "immunizations"("patientId", "code");
CREATE INDEX "immunizations_patientId_idx" ON "immunizations"("patientId");
ALTER TABLE "immunizations" ADD CONSTRAINT "immunizations_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "immunizations" ADD CONSTRAINT "immunizations_givenById_fkey" FOREIGN KEY ("givenById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
