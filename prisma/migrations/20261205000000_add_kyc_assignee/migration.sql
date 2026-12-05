ALTER TABLE "KYC"
  ADD COLUMN "assignedToUserId" TEXT;

CREATE INDEX "KYC_assignedToUserId_status_idx"
  ON "KYC"("assignedToUserId", "status");

-- Forward-only: dropping this column later would discard dossier assignments.
