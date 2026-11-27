-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "inviteGroupId" TEXT;

-- CreateTable
CREATE TABLE "InviteGroup" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InviteGroup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InviteGroup_code_key" ON "InviteGroup"("code");

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_inviteGroupId_fkey" FOREIGN KEY ("inviteGroupId") REFERENCES "InviteGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

