-- CreateTable
CREATE TABLE "PageError" (
    "day" TEXT NOT NULL,
    "screen" TEXT NOT NULL,
    "build" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PageError_pkey" PRIMARY KEY ("day","screen","build","text")
);

