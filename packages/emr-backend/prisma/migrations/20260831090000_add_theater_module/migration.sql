-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'THEATER_UPDATE';

-- CreateEnum
CREATE TYPE "TheaterCaseStatus" AS ENUM ('SCHEDULED', 'READY', 'CHECKED_IN', 'IN_PROGRESS', 'RECOVERY', 'COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "theater_rooms" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "theater_rooms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "theater_cases" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "encounterId" TEXT NOT NULL,
    "admissionId" TEXT,
    "theaterRoomId" TEXT,
    "procedureName" TEXT NOT NULL,
    "priority" TEXT NOT NULL DEFAULT 'ELECTIVE',
    "scheduledStart" TIMESTAMP(3) NOT NULL,
    "scheduledEnd" TIMESTAMP(3),
    "status" "TheaterCaseStatus" NOT NULL DEFAULT 'SCHEDULED',
    "cancelReason" TEXT,
    "surgeonId" TEXT NOT NULL,
    "anaesthetistId" TEXT,
    "scrubNurseId" TEXT,
    "circulatingNurseId" TEXT,
    "signInData" JSONB,
    "signInConfirmedById" TEXT,
    "signInConfirmedAt" TIMESTAMP(3),
    "timeOutData" JSONB,
    "timeOutConfirmedById" TEXT,
    "timeOutConfirmedAt" TIMESTAMP(3),
    "signOutData" JSONB,
    "signOutConfirmedById" TEXT,
    "signOutConfirmedAt" TIMESTAMP(3),
    "operationNoteId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "theater_cases_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "theater_rooms_name_key" ON "theater_rooms"("name");

-- CreateIndex
CREATE UNIQUE INDEX "theater_cases_operationNoteId_key" ON "theater_cases"("operationNoteId");

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "encounters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "admissions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_theaterRoomId_fkey" FOREIGN KEY ("theaterRoomId") REFERENCES "theater_rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_surgeonId_fkey" FOREIGN KEY ("surgeonId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_anaesthetistId_fkey" FOREIGN KEY ("anaesthetistId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_scrubNurseId_fkey" FOREIGN KEY ("scrubNurseId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_circulatingNurseId_fkey" FOREIGN KEY ("circulatingNurseId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_signInConfirmedById_fkey" FOREIGN KEY ("signInConfirmedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_timeOutConfirmedById_fkey" FOREIGN KEY ("timeOutConfirmedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_signOutConfirmedById_fkey" FOREIGN KEY ("signOutConfirmedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_operationNoteId_fkey" FOREIGN KEY ("operationNoteId") REFERENCES "operation_notes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
