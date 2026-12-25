-- Ward IV fluids: a log of every start, drip-rate change and stop (old and new rate, time, staff).
CREATE TABLE "iv_fluid_changes" (
    "id" TEXT NOT NULL,
    "administrationId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "fromDropsPerMinute" INTEGER,
    "toDropsPerMinute" INTEGER,
    "reason" TEXT,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "changedById" TEXT NOT NULL,
    CONSTRAINT "iv_fluid_changes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "iv_fluid_changes_administrationId_changedAt_idx" ON "iv_fluid_changes"("administrationId", "changedAt");
ALTER TABLE "iv_fluid_changes" ADD CONSTRAINT "iv_fluid_changes_administrationId_fkey" FOREIGN KEY ("administrationId") REFERENCES "iv_fluid_administrations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "iv_fluid_changes" ADD CONSTRAINT "iv_fluid_changes_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Existing bags: record who started them (and who stopped them). Earlier rate changes were not
-- kept, so the starting rate is left blank for bags still running and shown as the last rate.
INSERT INTO "iv_fluid_changes" ("id", "administrationId", "action", "toDropsPerMinute", "reason", "changedAt", "changedById")
SELECT gen_random_uuid()::text, a."id", 'START', NULL, 'Recorded before rate logging; last rate ' || COALESCE(a."dropsPerMinute"::text, 'not recorded') || ' drops/min', a."startedAt", a."startedById"
FROM "iv_fluid_administrations" a;
INSERT INTO "iv_fluid_changes" ("id", "administrationId", "action", "fromDropsPerMinute", "toDropsPerMinute", "reason", "changedAt", "changedById")
SELECT gen_random_uuid()::text, a."id", 'STOP', a."dropsPerMinute", 0, a."notes", a."stoppedAt", a."stoppedById"
FROM "iv_fluid_administrations" a WHERE a."stoppedAt" IS NOT NULL AND a."stoppedById" IS NOT NULL;
