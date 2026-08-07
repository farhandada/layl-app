-- DropIndex
DROP INDEX "Track_sourceUrl_key";

-- AlterTable
ALTER TABLE "Track" ADD COLUMN     "sourceEndSeconds" DOUBLE PRECISION,
ADD COLUMN     "sourceStartSeconds" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "Track_sourceUrl_idx" ON "Track"("sourceUrl");

-- CreateIndex
CREATE UNIQUE INDEX "Track_sourceUrl_sourceStartSeconds_key" ON "Track"("sourceUrl", "sourceStartSeconds");

