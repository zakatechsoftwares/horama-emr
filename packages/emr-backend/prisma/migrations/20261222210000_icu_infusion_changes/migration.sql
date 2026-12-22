-- ICU infusions: a log of every start, rate/dose change and stop (old and new values, time, staff),
-- and who stopped an infusion.
ALTER TABLE "icu_infusions" ADD COLUMN IF NOT EXISTS "stoppedById" TEXT;
ALTER TABLE "icu_infusions" ADD CONSTRAINT "icu_infusions_stoppedById_fkey" FOREIGN KEY ("stoppedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "icu_infusion_changes" (
    "id" TEXT NOT NULL,
    "infusionId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "fromRateMlHr" DOUBLE PRECISION,
    "toRateMlHr" DOUBLE PRECISION,
    "fromDose" TEXT,
    "toDose" TEXT,
    "reason" TEXT,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "changedById" TEXT NOT NULL,
    CONSTRAINT "icu_infusion_changes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "icu_infusion_changes_infusionId_changedAt_idx" ON "icu_infusion_changes"("infusionId", "changedAt");
ALTER TABLE "icu_infusion_changes" ADD CONSTRAINT "icu_infusion_changes_infusionId_fkey" FOREIGN KEY ("infusionId") REFERENCES "icu_infusions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "icu_infusion_changes" ADD CONSTRAINT "icu_infusion_changes_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Existing infusions: record their start (rate at start is not known for changed ones, so the
-- starting rate is taken as the current rate only when no change was ever noted).
INSERT INTO "icu_infusion_changes" ("id", "infusionId", "action", "toRateMlHr", "toDose", "changedAt", "changedById", "reason")
SELECT gen_random_uuid()::text, i."id", 'START',
       CASE WHEN i."notes" IS NULL OR i."notes" NOT LIKE '%ml/h%' THEN i."rateMlHr" END,
       CASE WHEN i."notes" IS NULL OR i."notes" NOT LIKE '%ml/h%' THEN i."dose" END,
       i."startedAt", i."startedById",
       CASE WHEN i."notes" LIKE '%ml/h%' THEN 'Recorded before change logging; earlier changes are in the notes' END
FROM "icu_infusions" i;
