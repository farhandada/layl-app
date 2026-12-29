-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "dayZone" TEXT,
ADD COLUMN     "dayZoneCity" TEXT,
ADD COLUMN     "nextDayZone" TEXT,
ADD COLUMN     "nextDayZoneAt" TIMESTAMP(3);

