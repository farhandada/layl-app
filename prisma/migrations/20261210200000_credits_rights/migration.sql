-- CreateTable
CREATE TABLE "SourceCredit" (
    "sourceUrl" TEXT NOT NULL,
    "channel" TEXT,
    "postedAt" TIMESTAMP(3),
    "pageUrl" TEXT,
    "reachable" BOOLEAN NOT NULL DEFAULT true,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SourceCredit_pkey" PRIMARY KEY ("sourceUrl")
);

-- CreateTable
CREATE TABLE "RightsRequest" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "link" TEXT NOT NULL,
    "trackId" TEXT,
    "role" TEXT NOT NULL,
    "wants" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "doneAt" TIMESTAMP(3),

    CONSTRAINT "RightsRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RightsRequest_doneAt_createdAt_idx" ON "RightsRequest"("doneAt", "createdAt");

