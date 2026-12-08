-- AlterTable
ALTER TABLE "LinkRequest" ADD COLUMN     "approvedAt" TIMESTAMP(3),
ADD COLUMN     "note" TEXT,
ADD COLUMN     "trackId" TEXT,
ADD COLUMN     "uploadBytes" INTEGER,
ADD COLUMN     "uploadKey" TEXT,
ADD COLUMN     "uploadName" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "LinkRequest_uploadKey_key" ON "LinkRequest"("uploadKey");

