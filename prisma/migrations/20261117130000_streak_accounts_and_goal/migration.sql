-- AlterTable
ALTER TABLE "ListenDay" ADD COLUMN     "goalSeconds" INTEGER;

-- CreateTable
CREATE TABLE "TesterListenDay" (
    "date" TEXT NOT NULL,
    "playCount" INTEGER NOT NULL DEFAULT 0,
    "secondsListened" INTEGER NOT NULL DEFAULT 0,
    "goalSeconds" INTEGER,

    CONSTRAINT "TesterListenDay_pkey" PRIMARY KEY ("date")
);

-- CreateTable
CREATE TABLE "AccountSetting" (
    "account" TEXT NOT NULL,
    "dailyGoalSeconds" INTEGER NOT NULL DEFAULT 300,

    CONSTRAINT "AccountSetting_pkey" PRIMARY KEY ("account")
);

