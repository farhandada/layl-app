-- CreateTable
CREATE TABLE "TimingFeedback" (
    "trackId" TEXT NOT NULL,
    "ayah" INTEGER NOT NULL,
    "verdict" TEXT NOT NULL,
    "startSeconds" DOUBLE PRECISION NOT NULL,
    "endSeconds" DOUBLE PRECISION NOT NULL,
    "method" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TimingFeedback_pkey" PRIMARY KEY ("trackId","ayah")
);

-- AddForeignKey
ALTER TABLE "TimingFeedback" ADD CONSTRAINT "TimingFeedback_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE CASCADE ON UPDATE CASCADE;

