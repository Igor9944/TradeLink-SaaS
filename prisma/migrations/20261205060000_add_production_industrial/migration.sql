CREATE TABLE IF NOT EXISTS "ProductionLine" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "lineType" TEXT NOT NULL,
  "capacity" DECIMAL(18,4),
  "availableCapacity" DECIMAL(18,4),
  "responsibleUserId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProductionLine_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProductionLine_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "ProductionLine_org_code_key" ON "ProductionLine"("organizationId", "code");
CREATE INDEX IF NOT EXISTS "ProductionLine_org_status_idx" ON "ProductionLine"("organizationId", "status");

CREATE TABLE IF NOT EXISTS "ManufacturingOrder" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "lineId" TEXT,
  "reference" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "productSku" TEXT NOT NULL,
  "plannedQuantity" DECIMAL(18,4) NOT NULL,
  "producedQuantity" DECIMAL(18,4) NOT NULL DEFAULT 0,
  "conformingQuantity" DECIMAL(18,4) NOT NULL DEFAULT 0,
  "rejectedQuantity" DECIMAL(18,4) NOT NULL DEFAULT 0,
  "lostQuantity" DECIMAL(18,4) NOT NULL DEFAULT 0,
  "unit" TEXT NOT NULL,
  "plannedStartAt" TIMESTAMP(3),
  "plannedEndAt" TIMESTAMP(3),
  "responsibleUserId" TEXT,
  "teamId" TEXT,
  "instructions" TEXT,
  "priority" TEXT NOT NULL DEFAULT 'NORMAL',
  "status" TEXT NOT NULL DEFAULT 'BROUILLON',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ManufacturingOrder_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ManufacturingOrder_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ManufacturingOrder_lineId_fkey"
    FOREIGN KEY ("lineId") REFERENCES "ProductionLine"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "ManufacturingOrder_reference_key" ON "ManufacturingOrder"("reference");
CREATE INDEX IF NOT EXISTS "ManufacturingOrder_org_status_idx" ON "ManufacturingOrder"("organizationId", "status");
CREATE INDEX IF NOT EXISTS "ManufacturingOrder_product_idx" ON "ManufacturingOrder"("productId");
CREATE INDEX IF NOT EXISTS "ManufacturingOrder_line_status_idx" ON "ManufacturingOrder"("lineId", "status");

CREATE TABLE IF NOT EXISTS "ProductionUpdate" (
  "id" TEXT NOT NULL,
  "manufacturingOrderId" TEXT NOT NULL,
  "operatorUserId" TEXT,
  "producedQuantity" DECIMAL(18,4) NOT NULL,
  "conformingQuantity" DECIMAL(18,4) NOT NULL,
  "rejectedQuantity" DECIMAL(18,4) NOT NULL,
  "lostQuantity" DECIMAL(18,4) NOT NULL,
  "effectiveDurationMinutes" INTEGER,
  "downtimeMinutes" INTEGER,
  "downtimeReason" TEXT,
  "observation" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductionUpdate_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProductionUpdate_order_fkey"
    FOREIGN KEY ("manufacturingOrderId") REFERENCES "ManufacturingOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "ProductionUpdate_order_created_idx" ON "ProductionUpdate"("manufacturingOrderId", "createdAt");
