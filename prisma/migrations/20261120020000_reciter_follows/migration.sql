-- CreateTable
CREATE TABLE "ReciterFollow" (
    "accountId" TEXT NOT NULL,
    "reciterId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReciterFollow_pkey" PRIMARY KEY ("accountId","reciterId")
);

-- CreateIndex
CREATE INDEX "ReciterFollow_reciterId_idx" ON "ReciterFollow"("reciterId");

-- AddForeignKey
ALTER TABLE "ReciterFollow" ADD CONSTRAINT "ReciterFollow_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReciterFollow" ADD CONSTRAINT "ReciterFollow_reciterId_fkey" FOREIGN KEY ("reciterId") REFERENCES "Reciter"("id") ON DELETE CASCADE ON UPDATE CASCADE;

