CREATE TABLE IF NOT EXISTS "InternationalOperation" (
  "id" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "operationType" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'BROUILLON',
  "originCountry" TEXT NOT NULL,
  "destinationCountry" TEXT NOT NULL,
  "importerOrganizationId" TEXT,
  "exporterOrganizationId" TEXT,
  "quoteId" TEXT,
  "orderId" TEXT,
  "contractId" TEXT,
  "invoiceId" TEXT,
  "incoterm" TEXT,
  "commercialDescription" TEXT,
  "createdByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InternationalOperation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InternationalOperation_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "InternationalOperation_reference_key"
  ON "InternationalOperation"("reference");
CREATE INDEX IF NOT EXISTS "InternationalOperation_organizationId_status_idx"
  ON "InternationalOperation"("organizationId", "status");
CREATE INDEX IF NOT EXISTS "InternationalOperation_operationType_status_idx"
  ON "InternationalOperation"("operationType", "status");
CREATE INDEX IF NOT EXISTS "InternationalOperation_originCountry_destinationCountry_idx"
  ON "InternationalOperation"("originCountry", "destinationCountry");

CREATE TABLE IF NOT EXISTS "InternationalOperationParticipant" (
  "id" TEXT NOT NULL,
  "operationId" TEXT NOT NULL,
  "organizationId" TEXT,
  "userId" TEXT,
  "role" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InternationalOperationParticipant_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InternationalOperationParticipant_operationId_fkey"
    FOREIGN KEY ("operationId") REFERENCES "InternationalOperation"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "InternationalOperationParticipant_operationId_idx" ON "InternationalOperationParticipant"("operationId");
CREATE INDEX IF NOT EXISTS "InternationalOperationParticipant_organizationId_idx" ON "InternationalOperationParticipant"("organizationId");
CREATE INDEX IF NOT EXISTS "InternationalOperationParticipant_userId_idx" ON "InternationalOperationParticipant"("userId");

CREATE TABLE IF NOT EXISTS "InternationalOperationDeadline" (
  "id" TEXT NOT NULL,
  "operationId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "dueAt" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InternationalOperationDeadline_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InternationalOperationDeadline_operationId_fkey"
    FOREIGN KEY ("operationId") REFERENCES "InternationalOperation"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "InternationalOperationDeadline_operationId_dueAt_idx" ON "InternationalOperationDeadline"("operationId", "dueAt");
CREATE INDEX IF NOT EXISTS "InternationalOperationDeadline_status_dueAt_idx" ON "InternationalOperationDeadline"("status", "dueAt");

CREATE TABLE IF NOT EXISTS "InternationalOperationEvent" (
  "id" TEXT NOT NULL,
  "operationId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "actorUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InternationalOperationEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InternationalOperationEvent_operationId_fkey"
    FOREIGN KEY ("operationId") REFERENCES "InternationalOperation"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "InternationalOperationEvent_operationId_createdAt_idx" ON "InternationalOperationEvent"("operationId", "createdAt");

CREATE TABLE IF NOT EXISTS "InternationalOperationDocument" (
  "id" TEXT NOT NULL,
  "operationId" TEXT NOT NULL,
  "documentId" TEXT,
  "name" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InternationalOperationDocument_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InternationalOperationDocument_operationId_fkey"
    FOREIGN KEY ("operationId") REFERENCES "InternationalOperation"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "InternationalOperationDocument_operationId_category_idx" ON "InternationalOperationDocument"("operationId", "category");
CREATE INDEX IF NOT EXISTS "InternationalOperationDocument_documentId_idx" ON "InternationalOperationDocument"("documentId");
