-- CreateEnum
CREATE TYPE "LabDiscipline" AS ENUM ('HAEMATOLOGY', 'IMMUNOLOGY', 'CHEMICAL_PATHOLOGY', 'MICROBIOLOGY', 'HISTOPATHOLOGY');

-- AlterTable
ALTER TABLE "services" ADD COLUMN "labDiscipline" "LabDiscipline";
