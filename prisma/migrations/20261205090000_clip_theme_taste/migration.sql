-- CreateTable
CREATE TABLE "ClipThemeTaste" (
    "accountId" TEXT NOT NULL,
    "theme" TEXT NOT NULL,
    "heard" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "liked" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ClipThemeTaste_pkey" PRIMARY KEY ("accountId","theme")
);

-- AddForeignKey
ALTER TABLE "ClipThemeTaste" ADD CONSTRAINT "ClipThemeTaste_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

