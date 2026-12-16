-- CreateTable
CREATE TABLE "TrackListenMonth" (
    "accountId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "trackId" TEXT NOT NULL,
    "plays" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "TrackListenMonth_pkey" PRIMARY KEY ("accountId","month","trackId")
);

-- CreateIndex
CREATE INDEX "TrackListenMonth_trackId_idx" ON "TrackListenMonth"("trackId");

-- AddForeignKey
ALTER TABLE "TrackListenMonth" ADD CONSTRAINT "TrackListenMonth_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrackListenMonth" ADD CONSTRAINT "TrackListenMonth_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE CASCADE ON UPDATE CASCADE;

