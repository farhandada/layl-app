/**
 * Which build the server is running, so an app left open learns of a deploy
 * (lib/build-check.ts). No database and no account: it is asked on every
 * return to the app, and Neon must be let sleep (lib/db-activity.ts).
 */
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(
    { build: process.env.NEXT_PUBLIC_BUILD_ID ?? "dev" },
    { headers: { "cache-control": "no-store" } },
  );
}
