-- AlterTable
ALTER TABLE "ImportJob" ADD COLUMN     "previewChannel" TEXT,
ADD COLUMN     "previewDurationSeconds" INTEGER,
ADD COLUMN     "previewThumbnailUrl" TEXT,
ADD COLUMN     "previewTitle" TEXT;

