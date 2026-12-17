-- CreateEnum
CREATE TYPE "StorePrintDocumentType" AS ENUM ('ORDER', 'TEST', 'CASH_CLOSING');

-- AlterTable
ALTER TABLE "store_print_jobs"
ADD COLUMN     "documentType" "StorePrintDocumentType" NOT NULL DEFAULT 'ORDER',
ADD COLUMN     "label" VARCHAR(120),
ALTER COLUMN "storeOrderId" DROP NOT NULL,
ALTER COLUMN "orderNumber" DROP NOT NULL;
