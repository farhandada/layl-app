import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/app/generated/prisma/client";
import { noteQuery } from "@/lib/db-activity";

// Prisma 7 takes the connection through a driver adapter rather than a `url`
// in schema.prisma. Swapping to Railway's Postgres is just a DATABASE_URL change.
function createClient() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set. Copy .env.example to .env.");
  }
  const client = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
    // Not for printing: every query stamps lib/db-activity.ts, which is how
    // the notification pass knows the database is already awake.
    log: [{ emit: "event", level: "query" }],
  });
  client.$on("query", noteQuery);
  return client;
}

// Next dev-mode hot reload would otherwise open a new pool on every edit.
const globalForPrisma = globalThis as unknown as { prisma?: ReturnType<typeof createClient> };

export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
