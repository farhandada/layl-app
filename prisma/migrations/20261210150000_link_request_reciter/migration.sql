-- AlterTable
ALTER TABLE "LinkRequest" ADD COLUMN     "reciterId" TEXT,
ADD COLUMN     "reciterName" TEXT;

-- AddForeignKey
ALTER TABLE "LinkRequest" ADD CONSTRAINT "LinkRequest_reciterId_fkey" FOREIGN KEY ("reciterId") REFERENCES "Reciter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

