-- AlterTable
ALTER TABLE "platform_settings"
  ALTER COLUMN "companyHomeTheme" SET DEFAULT 'AUTO';

UPDATE "platform_settings"
   SET "companyHomeTheme" = 'AUTO'
 WHERE "companyHomeTheme" = 'NONE';
