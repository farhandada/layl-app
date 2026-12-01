import { NextResponse } from "next/server";
import { isStreamedHost } from "@/lib/streamed-audio";

export const runtime = "nodejs";

/**
 * Where /offline-audio lands when no service worker answered it — in
 * development, where the worker isn't registered, or on the very first load
 * before it is. It sends the player to the recitation's own address, so a
 * "downloaded" track plays from the network rather than failing. Normally
 * public/sw.js answers this path from the phone's saved copy.
 *
 * Only to where recitations actually live, so this can't be used to send
 * anyone elsewhere: this site's own files, the R2 bucket, the hosts in
 * lib/streamed-audio.ts.
 */
export function GET(req: Request) {
  const raw = new URL(req.url).searchParams.get("u") ?? "";
  let target: URL;
  try {
    target = new URL(raw, req.url);
  } catch {
    return NextResponse.json({ error: "Bad address" }, { status: 400 });
  }
  const self = new URL(req.url);
  const r2 = process.env.R2_PUBLIC_BASE_URL ? new URL(process.env.R2_PUBLIC_BASE_URL) : null;
  const allowed =
    (target.host === self.host && target.pathname.startsWith("/api/files/")) ||
    (r2 !== null && target.host === r2.host) ||
    (target.protocol === "https:" && isStreamedHost(target.hostname));
  if (!allowed || !/^https?:$/.test(target.protocol)) {
    return NextResponse.json({ error: "Not a recitation address" }, { status: 400 });
  }
  return NextResponse.redirect(target, 302);
}
