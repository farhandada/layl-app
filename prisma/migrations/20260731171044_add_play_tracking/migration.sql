-- AlterTable
ALTER TABLE "Track" ADD COLUMN     "lastPlayedAt" TIMESTAMP(3),
ADD COLUMN     "playCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "resumePositionSeconds" INTEGER;

-- CreateIndex
CREATE INDEX "Track_lastPlayedAt_idx" ON "Track"("lastPlayedAt");
