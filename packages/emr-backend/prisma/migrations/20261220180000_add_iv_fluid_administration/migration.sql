-- CreateTable
CREATE TABLE "iv_fluid_administrations" (
    "id" TEXT NOT NULL,
    "admissionId" TEXT NOT NULL,
    "prescriptionLineId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedById" TEXT NOT NULL,
    "dropsPerMinute" INTEGER,
    "volumeMl" DOUBLE PRECISION,
    "stoppedAt" TIMESTAMP(3),
    "stoppedById" TEXT,
    "notes" TEXT,

    CONSTRAINT "iv_fluid_administrations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "iv_fluid_administrations_admissionId_idx" ON "iv_fluid_administrations"("admissionId");

-- CreateIndex
CREATE INDEX "iv_fluid_administrations_prescriptionLineId_idx" ON "iv_fluid_administrations"("prescriptionLineId");

-- AddForeignKey
ALTER TABLE "iv_fluid_administrations" ADD CONSTRAINT "iv_fluid_administrations_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "admissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "iv_fluid_administrations" ADD CONSTRAINT "iv_fluid_administrations_prescriptionLineId_fkey" FOREIGN KEY ("prescriptionLineId") REFERENCES "prescription_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "iv_fluid_administrations" ADD CONSTRAINT "iv_fluid_administrations_startedById_fkey" FOREIGN KEY ("startedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "iv_fluid_administrations" ADD CONSTRAINT "iv_fluid_administrations_stoppedById_fkey" FOREIGN KEY ("stoppedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
