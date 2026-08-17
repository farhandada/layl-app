-- AlterTable
ALTER TABLE "ImportJob" ADD COLUMN     "uploadKey" TEXT,
ADD COLUMN     "uploadName" TEXT,
ALTER COLUMN "sourceUrl" DROP NOT NULL;

