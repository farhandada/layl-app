-- CreateTable
CREATE TABLE "ClipTaste" (
    "accountId" TEXT NOT NULL,
    "reciterId" TEXT NOT NULL,
    "heard" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ClipTaste_pkey" PRIMARY KEY ("accountId","reciterId")
);

-- CreateIndex
CREATE INDEX "ClipTaste_reciterId_idx" ON "ClipTaste"("reciterId");

-- AddForeignKey
ALTER TABLE "ClipTaste" ADD CONSTRAINT "ClipTaste_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClipTaste" ADD CONSTRAINT "ClipTaste_reciterId_fkey" FOREIGN KEY ("reciterId") REFERENCES "Reciter"("id") ON DELETE CASCADE ON UPDATE CASCADE;

