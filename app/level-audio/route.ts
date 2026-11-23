import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * `/level-audio` is answered by the service worker (public/sw.js), which
 * levels the recitation's bytes on the way past (lib/levelled-audio.ts). A
 * request only gets here when the worker didn't take it — Safari bypasses
 * workers on a hard reload — and then the recitation plays as it is rather
 * than not at all: a redirect to where it lives. Only to the two places a
 * recitation can live, so this is not a way to send anyone anywhere.
 */
export function GET(req: Request) {
  const target = new URL(req.url).searchParams.get("u") ?? "";
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  const r2 = process.env.R2_PUBLIC_BASE_URL?.trim().replace(/\/+$/, "");
  const ours = r2 && target.startsWith(`${r2}/`);
  const mp3quran = url.protocol === "https:" && /(^|\.)mp3quran\.net$/.test(url.hostname);
  const local = url.origin === new URL(req.url).origin;
  if (!ours && !mp3quran && !local) return new NextResponse(null, { status: 400 });
  return NextResponse.redirect(url, 302);
}
