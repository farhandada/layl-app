-- AlterTable
ALTER TABLE "Track" ADD COLUMN     "publishedAt" TIMESTAMP(3);

-- Everything that already exists is, by definition, already in the library —
-- it has been browsable for as long as it has existed. Without this backfill a
-- nullable column reads as "draft" for every row and the entire library
-- disappears behind the review queue on deploy.
--
-- createdAt rather than now() so ordering by publishedAt matches the order
-- things actually appeared, instead of collapsing the whole back catalogue
-- onto the migration's timestamp.
UPDATE "Track" SET "publishedAt" = "createdAt" WHERE "publishedAt" IS NULL;

-- CreateIndex
CREATE INDEX "Track_publishedAt_idx" ON "Track"("publishedAt");
