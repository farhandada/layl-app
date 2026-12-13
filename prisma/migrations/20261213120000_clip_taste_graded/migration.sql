-- AlterTable
ALTER TABLE "ClipTaste" ADD COLUMN     "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "pass" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "quickRun" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "stay" DOUBLE PRECISION NOT NULL DEFAULT 0;


-- What was already noticed carries over: a passage heard through was a full
-- stay, one swiped past in its first seconds a pass.
UPDATE "ClipTaste" SET "stay" = "heard", "pass" = "skipped";
