-- CreateTable
CREATE TABLE "lab_report_prints" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "investigationIds" TEXT[],
    "printedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lab_report_prints_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lab_report_prints_patientId_idx" ON "lab_report_prints"("patientId");
