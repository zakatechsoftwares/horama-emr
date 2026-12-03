-- Lets the daily retention cleanup find old notifications without a full scan.
CREATE INDEX IF NOT EXISTS "notifications_createdAt_idx" ON "notifications"("createdAt");
