-- AlterTable
ALTER TABLE "platform_settings"
  ADD COLUMN "companyHomeTheme" VARCHAR(32) NOT NULL DEFAULT 'NONE',
  ADD COLUMN "companyHomeThemeAnimations" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "companyHomeThemeMessage" VARCHAR(160);
