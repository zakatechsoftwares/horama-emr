-- AlterTable: AnaesthesiaEvent.type from a fixed Postgres enum to a plain string,
-- so custom event categories beyond MEDICATION/FLUID/BLOOD_PRODUCT/COMPLICATION/NOTE
-- can be recorded without a schema migration for every new category.
ALTER TABLE "anaesthesia_events" ALTER COLUMN "type" TYPE TEXT USING "type"::TEXT;

-- DropEnum
DROP TYPE "AnaesthesiaEventType";
