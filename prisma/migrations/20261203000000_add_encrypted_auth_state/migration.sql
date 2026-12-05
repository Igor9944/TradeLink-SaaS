CREATE TABLE "AuthStateSnapshot" (
  "id" TEXT NOT NULL DEFAULT 'global',
  "encryptedPayload" TEXT NOT NULL,
  "nonce" TEXT NOT NULL,
  "authTag" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AuthStateSnapshot_pkey" PRIMARY KEY ("id")
);
