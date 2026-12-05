CREATE TABLE IF NOT EXISTS "MessageAttachmentObject" (
  "id" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "storageKey" TEXT NOT NULL,
  "attachmentData" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MessageAttachmentObject_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MessageAttachmentObject_storageKey_key" UNIQUE ("storageKey"),
  CONSTRAINT "MessageAttachmentObject_conversationId_fkey"
    FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "MessageAttachmentObject_conversationId_createdAt_idx"
  ON "MessageAttachmentObject" ("conversationId", "createdAt");
