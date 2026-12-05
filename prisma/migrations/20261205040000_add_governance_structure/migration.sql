CREATE TABLE IF NOT EXISTS "OrganizationUnit" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "parentUnitId" TEXT,
  "internalCode" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "unitType" TEXT NOT NULL,
  "country" TEXT,
  "address" TEXT,
  "responsibleUserId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OrganizationUnit_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OrganizationUnit_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "OrganizationUnit_parentUnitId_fkey"
    FOREIGN KEY ("parentUnitId") REFERENCES "OrganizationUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "OrganizationUnit_org_code_key"
  ON "OrganizationUnit"("organizationId", "internalCode");
CREATE INDEX IF NOT EXISTS "OrganizationUnit_org_status_idx"
  ON "OrganizationUnit"("organizationId", "status");
CREATE INDEX IF NOT EXISTS "OrganizationUnit_parent_idx"
  ON "OrganizationUnit"("parentUnitId");

CREATE TABLE IF NOT EXISTS "GovernanceChangeRequest" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "requestedByUserId" TEXT NOT NULL,
  "changeType" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "reviewedByUserId" TEXT,
  "reviewReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMP(3),
  CONSTRAINT "GovernanceChangeRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "GovernanceChangeRequest_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "GovernanceChangeRequest_org_status_created_idx"
  ON "GovernanceChangeRequest"("organizationId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "GovernanceChangeRequest_changeType_idx"
  ON "GovernanceChangeRequest"("changeType");
