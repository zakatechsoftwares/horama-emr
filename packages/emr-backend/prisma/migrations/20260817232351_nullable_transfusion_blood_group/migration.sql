-- AlterTable
ALTER TABLE "patients" ADD COLUMN     "bloodGroup" "BloodGroup";

-- AlterTable
ALTER TABLE "transfusion_requests" ALTER COLUMN "bloodGroup" DROP NOT NULL;

