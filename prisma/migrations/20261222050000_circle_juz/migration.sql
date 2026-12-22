-- CreateTable
CREATE TABLE "CircleJuz" (
    "circleId" TEXT NOT NULL,
    "juz" INTEGER NOT NULL,
    "accountId" TEXT,
    "takenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "doneAt" TIMESTAMP(3),

    CONSTRAINT "CircleJuz_pkey" PRIMARY KEY ("circleId","juz")
);

-- CreateTable
CREATE TABLE "JuzHeard" (
    "accountId" TEXT NOT NULL,
    "juz" INTEGER NOT NULL,
    "heard" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "JuzHeard_pkey" PRIMARY KEY ("accountId","juz")
);

-- CreateIndex
CREATE INDEX "CircleJuz_accountId_idx" ON "CircleJuz"("accountId");

-- AddForeignKey
ALTER TABLE "CircleJuz" ADD CONSTRAINT "CircleJuz_circleId_fkey" FOREIGN KEY ("circleId") REFERENCES "Circle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CircleJuz" ADD CONSTRAINT "CircleJuz_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JuzHeard" ADD CONSTRAINT "JuzHeard_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

