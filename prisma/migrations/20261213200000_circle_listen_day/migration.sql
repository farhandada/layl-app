-- CreateTable
CREATE TABLE "CircleListenDay" (
    "accountId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "secondsListened" INTEGER NOT NULL DEFAULT 0,
    "goalSeconds" INTEGER,

    CONSTRAINT "CircleListenDay_pkey" PRIMARY KEY ("accountId","date")
);

-- AddForeignKey
ALTER TABLE "CircleListenDay" ADD CONSTRAINT "CircleListenDay_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Every day so far carries over as the phone counted it: no time of day was
-- ever kept, so a past day cannot be re-cut on Central time. For a phone in
-- Central, which is nearly every one, the two were the same day anyway.
INSERT INTO "CircleListenDay" ("accountId", "date", "secondsListened", "goalSeconds")
SELECT "accountId", "date", "secondsListened", "goalSeconds" FROM "ListenDay" WHERE "secondsListened" > 0;
