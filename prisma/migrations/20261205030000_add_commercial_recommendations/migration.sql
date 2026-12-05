CREATE TABLE IF NOT EXISTS "CommercialRecommendation" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "userId" TEXT,
  "targetType" TEXT NOT NULL,
  "targetId" TEXT NOT NULL,
  "score" INTEGER NOT NULL,
  "reasons" JSONB NOT NULL,
  "missingCriteria" JSONB,
  "algorithmVersion" TEXT NOT NULL DEFAULT 'b2b-match-v1',
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "calculatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommercialRecommendation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CommercialRecommendation_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CommercialRecommendation_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "CommercialRecommendation_org_target_algo_key"
  ON "CommercialRecommendation"("organizationId", "targetType", "targetId", "algorithmVersion");
CREATE INDEX IF NOT EXISTS "CommercialRecommendation_org_status_score_idx"
  ON "CommercialRecommendation"("organizationId", "status", "score");
CREATE INDEX IF NOT EXISTS "CommercialRecommendation_target_idx"
  ON "CommercialRecommendation"("targetType", "targetId");

CREATE TABLE IF NOT EXISTS "RecommendationPreference" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "sectors" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "countries" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "categories" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "originCountries" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "preferredLanguage" TEXT NOT NULL DEFAULT 'fr',
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RecommendationPreference_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RecommendationPreference_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RecommendationPreference_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "RecommendationPreference_org_user_key"
  ON "RecommendationPreference"("organizationId", "userId");
CREATE INDEX IF NOT EXISTS "RecommendationPreference_org_idx"
  ON "RecommendationPreference"("organizationId");
