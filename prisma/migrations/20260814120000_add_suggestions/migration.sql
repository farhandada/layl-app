-- CreateEnum
CREATE TYPE "SuggestionCategory" AS ENUM ('feature', 'bug', 'content', 'other');

-- CreateEnum
CREATE TYPE "SuggestionStatus" AS ENUM ('new', 'planned', 'done', 'declined');

-- CreateTable
CREATE TABLE "Suggestion" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "category" "SuggestionCategory" NOT NULL,
    "message" TEXT NOT NULL,
    "email" TEXT,
    "status" "SuggestionStatus" NOT NULL DEFAULT 'new',

    CONSTRAINT "Suggestion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Suggestion_status_createdAt_idx" ON "Suggestion"("status", "createdAt");

