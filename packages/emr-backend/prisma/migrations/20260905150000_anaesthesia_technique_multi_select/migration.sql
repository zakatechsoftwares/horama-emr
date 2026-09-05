-- AlterTable: AnaesthesiaRecord.anaesthesiaTechnique from a single nullable string
-- to a text array, so the anaesthetist can select more than one technique (e.g.
-- General + Regional Block) instead of relying on the old "COMBINED" catch-all.
-- Existing single values are wrapped into a one-element array; nulls become [].
ALTER TABLE "anaesthesia_records"
  ALTER COLUMN "anaesthesiaTechnique" DROP DEFAULT,
  ALTER COLUMN "anaesthesiaTechnique" TYPE TEXT[] USING (
    CASE WHEN "anaesthesiaTechnique" IS NULL THEN ARRAY[]::TEXT[] ELSE ARRAY["anaesthesiaTechnique"] END
  ),
  ALTER COLUMN "anaesthesiaTechnique" SET DEFAULT ARRAY[]::TEXT[],
  ALTER COLUMN "anaesthesiaTechnique" SET NOT NULL;
