CREATE TABLE IF NOT EXISTS "PublicEditorialPage" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL DEFAULT 'org-tradelink-hq',
  "slug" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PUBLISHED',
  "version" INTEGER NOT NULL DEFAULT 1,
  "titleJson" JSONB NOT NULL,
  "subtitleJson" JSONB NOT NULL,
  "badgeJson" JSONB NOT NULL,
  "seoTitleJson" JSONB NOT NULL,
  "seoDescriptionJson" JSONB NOT NULL,
  "sectionsJson" JSONB NOT NULL,
  "primaryCtaLabelJson" JSONB,
  "primaryCtaHref" TEXT,
  "secondaryCtaLabelJson" JSONB,
  "secondaryCtaHref" TEXT,
  "updatedById" TEXT,
  "publishedById" TEXT,
  "publishedAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deletedAt" TIMESTAMPTZ,
  CONSTRAINT "PublicEditorialPage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PublicEditorialPage_slug_key" UNIQUE ("slug"),
  CONSTRAINT "PublicEditorialPage_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "PublicEditorialPage_organizationId_status_idx"
  ON "PublicEditorialPage" ("organizationId", "status");

CREATE TABLE IF NOT EXISTS "PublicContactInquiry" (
  "id" TEXT NOT NULL,
  "referenceCode" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL DEFAULT 'org-tradelink-hq',
  "fullName" TEXT NOT NULL,
  "companyName" TEXT NOT NULL,
  "registrationNumber" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "locale" TEXT NOT NULL DEFAULT 'fr',
  "subject" TEXT NOT NULL DEFAULT 'GENERAL',
  "message" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'NEW',
  "assignedToUserId" TEXT,
  "resolutionNote" TEXT,
  "idempotencyKey" TEXT,
  "correlationId" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "respondedAt" TIMESTAMPTZ,
  "deletedAt" TIMESTAMPTZ,
  CONSTRAINT "PublicContactInquiry_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PublicContactInquiry_referenceCode_key" UNIQUE ("referenceCode"),
  CONSTRAINT "PublicContactInquiry_idempotencyKey_key" UNIQUE ("idempotencyKey"),
  CONSTRAINT "PublicContactInquiry_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "PublicContactInquiry_organizationId_status_createdAt_idx"
  ON "PublicContactInquiry" ("organizationId", "status", "createdAt");

CREATE INDEX IF NOT EXISTS "PublicContactInquiry_assignedToUserId_status_idx"
  ON "PublicContactInquiry" ("assignedToUserId", "status");
