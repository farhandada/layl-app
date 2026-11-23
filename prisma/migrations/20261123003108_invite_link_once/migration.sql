-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "inviteLinkUsedAt" TIMESTAMP(3);


-- A tester already seen has joined, by the link or the code, so their link
-- counts as used: the invite that went to a group chat stops working now
-- rather than once more for whoever opens it next.
UPDATE "Account" SET "inviteLinkUsedAt" = "lastSeenAt"
WHERE "role" = 'listener' AND "lastSeenAt" IS NOT NULL;
