-- AlterTable
ALTER TABLE "TrackState" ADD COLUMN     "playCount" INTEGER NOT NULL DEFAULT 0;


-- Until now every play was the owner's, so the owner's count is the total so
-- far. Rows for tracks played but never given a TrackState (none should be
-- missing: the accounts migration copied every played track) are created.
INSERT INTO "TrackState" ("accountId", "trackId", "lastPlayedAt", "playCount")
SELECT 'owner', "id", "lastPlayedAt", "playCount" FROM "Track" WHERE "playCount" > 0
ON CONFLICT ("accountId", "trackId") DO UPDATE SET "playCount" = EXCLUDED."playCount";
