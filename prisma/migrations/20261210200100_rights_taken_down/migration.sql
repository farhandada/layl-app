-- AlterTable
ALTER TABLE "RightsRequest" ADD COLUMN     "takenDown" TEXT;

-- CreateIndex
CREATE INDEX "RightsRequest_takenDown_idx" ON "RightsRequest"("takenDown");

