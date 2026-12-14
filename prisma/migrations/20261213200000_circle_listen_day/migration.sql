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
-- A phone ahead of Central may already hold a row dated tomorrow; all of it
-- was listened to on or before Central's today, so it is counted there, or
-- it would stay hidden tonight and open tomorrow as a head start.
INSERT INTO "CircleListenDay" ("accountId", "date", "secondsListened", "goalSeconds")
SELECT "accountId",
       LEAST("date", to_char(now() AT TIME ZONE 'America/Chicago', 'YYYY-MM-DD')),
       SUM("secondsListened"),
       MAX("goalSeconds")
FROM "ListenDay"
WHERE "secondsListened" > 0
GROUP BY "accountId", LEAST("date", to_char(now() AT TIME ZONE 'America/Chicago', 'YYYY-MM-DD'));
