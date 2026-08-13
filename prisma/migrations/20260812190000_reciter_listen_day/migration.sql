-- CreateTable
CREATE TABLE "ReciterListenDay" (
    "date" TEXT NOT NULL,
    "reciterId" TEXT NOT NULL,
    "secondsListened" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ReciterListenDay_pkey" PRIMARY KEY ("date","reciterId")
);

-- CreateIndex
CREATE INDEX "ReciterListenDay_reciterId_idx" ON "ReciterListenDay"("reciterId");

-- AddForeignKey
ALTER TABLE "ReciterListenDay" ADD CONSTRAINT "ReciterListenDay_reciterId_fkey" FOREIGN KEY ("reciterId") REFERENCES "Reciter"("id") ON DELETE CASCADE ON UPDATE CASCADE;

