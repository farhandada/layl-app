-- AlterTable
ALTER TABLE "ListenDay" ADD COLUMN     "restoring" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "wonBack" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "PushSubscription" ADD COLUMN     "restoreSentOn" TEXT;

