-- CreateEnum
CREATE TYPE "DetectionMethod" AS ENUM ('title', 'audio', 'ocr', 'manual');

-- AlterTable
ALTER TABLE "Track" ADD COLUMN     "detectionConfidence" DOUBLE PRECISION,
ADD COLUMN     "detectionMethod" "DetectionMethod",
ADD COLUMN     "needsReview" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "Track_needsReview_idx" ON "Track"("needsReview");
