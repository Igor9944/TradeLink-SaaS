CREATE TABLE IF NOT EXISTS "CommercialRelation" (
  "id" TEXT NOT NULL,
  "ownerOrganizationId" TEXT NOT NULL,
  "partnerOrganizationId" TEXT NOT NULL,
  "partnerCategory" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PROSPECT',
  "internalTags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "createdByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CommercialRelation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CommercialRelation_ownerOrganizationId_fkey"
    FOREIGN KEY ("ownerOrganizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CommercialRelation_partnerOrganizationId_fkey"
    FOREIGN KEY ("partnerOrganizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "CommercialRelation_ownerOrganizationId_partnerOrganizationId_key"
  ON "CommercialRelation"("ownerOrganizationId", "partnerOrganizationId");
CREATE INDEX IF NOT EXISTS "CommercialRelation_ownerOrganizationId_status_idx"
  ON "CommercialRelation"("ownerOrganizationId", "status");
CREATE INDEX IF NOT EXISTS "CommercialRelation_partnerOrganizationId_idx"
  ON "CommercialRelation"("partnerOrganizationId");

CREATE TABLE IF NOT EXISTS "CommercialRelationNote" (
  "id" TEXT NOT NULL,
  "relationId" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "authorUserId" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommercialRelationNote_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CommercialRelationNote_relationId_fkey"
    FOREIGN KEY ("relationId") REFERENCES "CommercialRelation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CommercialRelationNote_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "CommercialRelationNote_relationId_createdAt_idx"
  ON "CommercialRelationNote"("relationId", "createdAt");
CREATE INDEX IF NOT EXISTS "CommercialRelationNote_organizationId_idx"
  ON "CommercialRelationNote"("organizationId");

CREATE TABLE IF NOT EXISTS "CommercialRelationReminder" (
  "id" TEXT NOT NULL,
  "relationId" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "ownerUserId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "dueAt" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommercialRelationReminder_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CommercialRelationReminder_relationId_fkey"
    FOREIGN KEY ("relationId") REFERENCES "CommercialRelation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CommercialRelationReminder_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "CommercialRelationReminder_organizationId_status_dueAt_idx"
  ON "CommercialRelationReminder"("organizationId", "status", "dueAt");
CREATE INDEX IF NOT EXISTS "CommercialRelationReminder_relationId_idx"
  ON "CommercialRelationReminder"("relationId");
