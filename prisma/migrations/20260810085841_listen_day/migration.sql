-- CreateTable
CREATE TABLE "ListenDay" (
    "date" TEXT NOT NULL,
    "playCount" INTEGER NOT NULL DEFAULT 0,
    "secondsListened" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ListenDay_pkey" PRIMARY KEY ("date")
);

