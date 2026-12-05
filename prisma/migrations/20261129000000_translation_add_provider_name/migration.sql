-- ============================================================================
-- Migration: 20261129000000_translation_add_provider_name
-- TradeLink V6.2 — Adds providerName column to Translation table
-- and inserts GOOGLE_CLOUD_TRANSLATE into TranslationProviderConfig.
-- Additive only — no existing data is modified or deleted.
-- ============================================================================

-- Add providerName to Translation table (tracking which engine produced each translation)
ALTER TABLE "Translation" ADD COLUMN IF NOT EXISTS "providerName" TEXT;

-- Register Google Cloud Translation as a provider in the config table
INSERT INTO "TranslationProviderConfig" (
  "id",
  "providerName",
  "isActive",
  "priorityOrder",
  "quotaLimitPerDay",
  "quotaUsedToday",
  "costPer1kTokens",
  "timeoutMs",
  "createdAt",
  "updatedAt"
) VALUES (
  gen_random_uuid(),
  'GOOGLE_CLOUD_TRANSLATE',
  true,
  1,
  1000000,
  0,
  0.020000,
  3000,
  NOW(),
  NOW()
) ON CONFLICT ("providerName") DO NOTHING;
