-- AlterTable
ALTER TABLE "Feedback" ADD COLUMN     "changedAt" TIMESTAMP(3),
ADD COLUMN     "readAt" TIMESTAMP(3),
ADD COLUMN     "reply" TEXT,
ADD COLUMN     "seenAt" TIMESTAMP(3),
ADD COLUMN     "status" TEXT;


-- Notes from before read-state existed were shown on the owner's list
-- already; they start read, so the Settings badge counts only what is new.
UPDATE "Feedback" SET "readAt" = "createdAt" WHERE "readAt" IS NULL;
