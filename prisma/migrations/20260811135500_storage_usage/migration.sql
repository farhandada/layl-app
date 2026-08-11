-- CreateTable
CREATE TABLE "StorageUsage" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "bytesUsed" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "StorageUsage_pkey" PRIMARY KEY ("id")
);

