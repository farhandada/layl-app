-- CreateEnum
CREATE TYPE "LinkRequestStatus" AS ENUM ('sent', 'declined');

-- CreateTable
CREATE TABLE "LinkRequest" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "accountId" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "status" "LinkRequestStatus" NOT NULL DEFAULT 'sent',
    "reason" TEXT,
    "notifiedAt" TIMESTAMP(3),

    CONSTRAINT "LinkRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LinkRequest_status_createdAt_idx" ON "LinkRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "LinkRequest_sourceUrl_idx" ON "LinkRequest"("sourceUrl");

-- CreateIndex
CREATE UNIQUE INDEX "LinkRequest_accountId_sourceUrl_key" ON "LinkRequest"("accountId", "sourceUrl");

-- AddForeignKey
ALTER TABLE "LinkRequest" ADD CONSTRAINT "LinkRequest_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

