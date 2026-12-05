-- CreateEnum
CREATE TYPE "PartnerApiKeyStatus" AS ENUM ('ACTIVE', 'REVOKED');

-- CreateTable
CREATE TABLE "partner_api_keys" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "partnerSystem" VARCHAR(40) NOT NULL,
    "keyPrefix" VARCHAR(24) NOT NULL,
    "keyHash" VARCHAR(64) NOT NULL,
    "scopes" TEXT[],
    "defaultServiceTypeId" TEXT,
    "rateLimitPerMinute" INTEGER,
    "status" "PartnerApiKeyStatus" NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "createdByUserId" TEXT NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "revokedByUserId" TEXT,
    "revocationReason" VARCHAR(300),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "partner_api_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partner_delivery_links" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "partnerApiKeyId" TEXT NOT NULL,
    "deliveryId" TEXT NOT NULL,
    "partnerSystem" VARCHAR(40) NOT NULL,
    "externalOrderId" VARCHAR(100) NOT NULL,
    "idempotencyKey" VARCHAR(128),
    "requestHash" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_delivery_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "partner_api_keys_keyPrefix_key" ON "partner_api_keys"("keyPrefix");

-- CreateIndex
CREATE INDEX "partner_api_keys_companyId_status_idx" ON "partner_api_keys"("companyId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "partner_delivery_links_deliveryId_key" ON "partner_delivery_links"("deliveryId");

-- CreateIndex
CREATE INDEX "partner_delivery_links_companyId_createdAt_idx" ON "partner_delivery_links"("companyId", "createdAt");

-- CreateIndex
CREATE INDEX "partner_delivery_links_partnerApiKeyId_idx" ON "partner_delivery_links"("partnerApiKeyId");

-- CreateIndex
CREATE UNIQUE INDEX "partner_delivery_links_company_system_external_key" ON "partner_delivery_links"("companyId", "partnerSystem", "externalOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "partner_delivery_links_company_system_idempotency_key" ON "partner_delivery_links"("companyId", "partnerSystem", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "partner_api_keys" ADD CONSTRAINT "partner_api_keys_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_api_keys" ADD CONSTRAINT "partner_api_keys_defaultServiceTypeId_fkey" FOREIGN KEY ("defaultServiceTypeId") REFERENCES "service_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_api_keys" ADD CONSTRAINT "partner_api_keys_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_api_keys" ADD CONSTRAINT "partner_api_keys_revokedByUserId_fkey" FOREIGN KEY ("revokedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_delivery_links" ADD CONSTRAINT "partner_delivery_links_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_delivery_links" ADD CONSTRAINT "partner_delivery_links_partnerApiKeyId_fkey" FOREIGN KEY ("partnerApiKeyId") REFERENCES "partner_api_keys"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_delivery_links" ADD CONSTRAINT "partner_delivery_links_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "deliveries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
