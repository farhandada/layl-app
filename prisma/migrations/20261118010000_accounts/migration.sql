-- Accounts (Nov 2026): every per-person row gets an owner. Existing rows are
-- the owner's, so each new accountId column defaults to 'owner', and that row
-- is created first so the foreign keys added at the end have it to point at.

-- CreateTable
CREATE TABLE "Account" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'listener',
    "inviteCode" TEXT,
    "disabledAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3),
    "dailyGoalSeconds" INTEGER NOT NULL DEFAULT 300,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- The owner, carrying the daily goal they had already chosen.
INSERT INTO "Account" ("id", "name", "role", "dailyGoalSeconds")
SELECT 'owner', 'Farhan', 'admin',
       COALESCE((SELECT "dailyGoalSeconds" FROM "AccountSetting" WHERE "account" = 'admin'), 300);

-- AlterTable
ALTER TABLE "Favorite" DROP CONSTRAINT "Favorite_pkey",
ADD COLUMN     "accountId" TEXT NOT NULL DEFAULT 'owner',
ADD CONSTRAINT "Favorite_pkey" PRIMARY KEY ("accountId", "trackId");

-- AlterTable
ALTER TABLE "ListenDay" DROP CONSTRAINT "ListenDay_pkey",
ADD COLUMN     "accountId" TEXT NOT NULL DEFAULT 'owner',
ADD CONSTRAINT "ListenDay_pkey" PRIMARY KEY ("accountId", "date");

-- AlterTable
ALTER TABLE "Playlist" ADD COLUMN     "accountId" TEXT NOT NULL DEFAULT 'owner';

-- AlterTable
ALTER TABLE "ReciterListenDay" DROP CONSTRAINT "ReciterListenDay_pkey",
ADD COLUMN     "accountId" TEXT NOT NULL DEFAULT 'owner',
ADD CONSTRAINT "ReciterListenDay_pkey" PRIMARY KEY ("accountId", "date", "reciterId");

-- CreateTable
CREATE TABLE "TrackState" (
    "accountId" TEXT NOT NULL,
    "trackId" TEXT NOT NULL,
    "lastPlayedAt" TIMESTAMP(3),
    "resumePositionSeconds" INTEGER,

    CONSTRAINT "TrackState_pkey" PRIMARY KEY ("accountId","trackId")
);

-- The owner's resume points and recent plays, moved off Track. Track keeps
-- its own lastPlayedAt as a popularity tie-break; its resumePositionSeconds
-- is left in place, unused, for one release (see the schema).
INSERT INTO "TrackState" ("accountId", "trackId", "lastPlayedAt", "resumePositionSeconds")
SELECT 'owner', "id", "lastPlayedAt", "resumePositionSeconds"
FROM "Track"
WHERE "lastPlayedAt" IS NOT NULL OR "resumePositionSeconds" IS NOT NULL;

-- The shared test password's streak and the per-role goal table: the first
-- had no tester behind it, the second now lives on Account.
-- DropTable
DROP TABLE "AccountSetting";

-- DropTable
DROP TABLE "TesterListenDay";

-- CreateIndex
CREATE UNIQUE INDEX "Account_inviteCode_key" ON "Account"("inviteCode");

-- CreateIndex
CREATE INDEX "TrackState_accountId_lastPlayedAt_idx" ON "TrackState"("accountId", "lastPlayedAt");

-- CreateIndex
CREATE INDEX "Favorite_trackId_idx" ON "Favorite"("trackId");

-- CreateIndex
CREATE INDEX "Playlist_accountId_idx" ON "Playlist"("accountId");

-- AddForeignKey
ALTER TABLE "Playlist" ADD CONSTRAINT "Playlist_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Favorite" ADD CONSTRAINT "Favorite_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrackState" ADD CONSTRAINT "TrackState_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrackState" ADD CONSTRAINT "TrackState_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ListenDay" ADD CONSTRAINT "ListenDay_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReciterListenDay" ADD CONSTRAINT "ReciterListenDay_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

