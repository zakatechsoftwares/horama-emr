-- When the password last changed: access tokens issued before it are refused (review P3).
ALTER TABLE "users" ADD COLUMN "passwordChangedAt" TIMESTAMP(3);
