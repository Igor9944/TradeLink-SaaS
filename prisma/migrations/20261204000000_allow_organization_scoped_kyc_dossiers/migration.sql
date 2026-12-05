-- Allow one KYC dossier per user and organization instead of one dossier per user.
-- Personal dossiers (without an organization) remain unique per user.
CREATE INDEX IF NOT EXISTS "KYC_userId_idx"
  ON "KYC"("userId");

CREATE UNIQUE INDEX IF NOT EXISTS "KYC_organizationId_userId_key"
  ON "KYC"("organizationId", "userId");

CREATE UNIQUE INDEX IF NOT EXISTS "KYC_personal_userId_key"
  ON "KYC"("userId")
  WHERE "organizationId" IS NULL;

DROP INDEX IF EXISTS "KYC_userId_key";

-- This migration is forward-only after a user has multiple organization dossiers:
-- restoring the old global uniqueness constraint would then fail.
