import { NextResponse } from "next/server";
import { TESTERS_UNLOCK_COOKIE, testersUnlocked } from "@/lib/auth";

/**
 * Settings → Testers asks for TESTERS_CODE before it opens (lib/auth.ts).
 * The routes behind that screen ask too, or the lock would only hide a list
 * anyone holding the owner's phone could fetch. Called after `ownerOnly`, so
 * the answer here is only ever the owner's: 423, not 401/403, which
 * `pnpm test:owner-only` reads as "this route let a tester through".
 *
 *   const locked = await testersLocked(req);
 *   if (locked) return locked;
 */
export async function testersLocked(req: Request): Promise<NextResponse | null> {
  const cookie = req.headers.get("cookie") ?? "";
  const token = cookie
    .split(/;\s*/)
    .find((c) => c.startsWith(`${TESTERS_UNLOCK_COOKIE}=`))
    ?.slice(TESTERS_UNLOCK_COOKIE.length + 1);
  if (await testersUnlocked(token ? decodeURIComponent(token) : null)) return null;
  return NextResponse.json({ error: "Enter the code again", locked: true }, { status: 423 });
}
