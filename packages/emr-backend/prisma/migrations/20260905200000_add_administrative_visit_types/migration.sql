-- AlterEnum
-- Adds the two administrative Visit types the medical-report/death-certificate
-- "apply" flow was already trying to use (as a raw, never-valid string) before
-- these values existed.
ALTER TYPE "EncounterType" ADD VALUE 'MEDICAL_REPORT';
ALTER TYPE "EncounterType" ADD VALUE 'DEATH_CERTIFICATE';
