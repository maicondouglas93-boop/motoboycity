-- CreateEnum
CREATE TYPE "StorePrintTrigger" AS ENUM ('AO_CHEGAR', 'AO_ACEITAR');

-- CreateEnum
CREATE TYPE "StorePrintAgentStatus" AS ENUM ('ACTIVE', 'REVOKED');

-- CreateEnum
CREATE TYPE "StorePrintJobStatus" AS ENUM ('PENDING', 'CLAIMED', 'PRINTED', 'FAILED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "StorePrintJobTrigger" AS ENUM ('AUTO_ON_ARRIVAL', 'AUTO_ON_ACCEPT', 'MANUAL');

-- CreateTable
CREATE TABLE "store_print_settings" (
    "companyId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "trigger" "StorePrintTrigger" NOT NULL DEFAULT 'AO_CHEGAR',
    "copies" INTEGER NOT NULL DEFAULT 1,
    "autoCut" BOOLEAN NOT NULL DEFAULT true,
    "beepOnPrint" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "store_print_settings_pkey" PRIMARY KEY ("companyId")
);

-- CreateTable
CREATE TABLE "store_print_agents" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "keyPrefix" VARCHAR(24) NOT NULL,
    "keyHash" VARCHAR(64) NOT NULL,
    "status" "StorePrintAgentStatus" NOT NULL DEFAULT 'ACTIVE',
    "lastSeenAt" TIMESTAMP(3),
    "printerName" VARCHAR(160),
    "printerMode" VARCHAR(30),
    "appVersion" VARCHAR(40),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "store_print_agents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_print_jobs" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "storeOrderId" TEXT NOT NULL,
    "orderNumber" INTEGER NOT NULL,
    "trigger" "StorePrintJobTrigger" NOT NULL,
    "status" "StorePrintJobStatus" NOT NULL DEFAULT 'PENDING',
    "idempotencyKey" VARCHAR(128) NOT NULL,
    "copies" INTEGER NOT NULL DEFAULT 1,
    "payload" JSONB NOT NULL,
    "claimedByAgentId" TEXT,
    "claimedAt" TIMESTAMP(3),
    "printedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" VARCHAR(300),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "store_print_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "store_print_agents_keyPrefix_key" ON "store_print_agents"("keyPrefix");

-- CreateIndex
CREATE INDEX "store_print_agents_companyId_status_idx" ON "store_print_agents"("companyId", "status");

-- CreateIndex
CREATE INDEX "store_print_jobs_companyId_status_createdAt_idx" ON "store_print_jobs"("companyId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "store_print_jobs_storeOrderId_idx" ON "store_print_jobs"("storeOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "store_print_jobs_company_idempotency_key" ON "store_print_jobs"("companyId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "store_print_settings" ADD CONSTRAINT "store_print_settings_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_print_agents" ADD CONSTRAINT "store_print_agents_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_print_jobs" ADD CONSTRAINT "store_print_jobs_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_print_jobs" ADD CONSTRAINT "store_print_jobs_storeOrderId_fkey" FOREIGN KEY ("storeOrderId") REFERENCES "store_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_print_jobs" ADD CONSTRAINT "store_print_jobs_claimedByAgentId_fkey" FOREIGN KEY ("claimedByAgentId") REFERENCES "store_print_agents"("id") ON DELETE SET NULL ON UPDATE CASCADE;
