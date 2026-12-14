import { NextResponse } from "next/server";
import { ownerOnly } from "@/lib/owner-only";
import { youtubePreview } from "@/lib/youtube-api";

export const runtime = "nodejs";

/**
 * What a requested link is, for the owner's Requests row: the video's own
 * title, picture and length (the owner's pick, 1 of
 * mockups/favorites-requests/req-board.png, Dec 14 2026: a bare address said
 * nothing about what was being asked for).
 *
 * YouTube only, because that is the one site that answers without yt-dlp
 * (lib/youtube-api.ts); a TikTok or Instagram row keeps its address. Display
 * only, as everything from that file is: nothing here becomes a label.
 *
 * Reads no database, so a row's picture never keeps Neon awake, and answers
 * are kept for the life of the process: the list is re-read on every return
 * to the page and a title doesn't change.
 */
type Preview = { title: string; thumbnailUrl: string | null; durationSeconds: number | null };
const kept = new Map<string, Preview | null>();
const KEPT_MAX = 300;

export async function GET(req: Request) {
  const refused = await ownerOnly(req);
  if (refused) return refused;
  const url = (new URL(req.url).searchParams.get("url") ?? "").slice(0, 500);
  if (!kept.has(url)) {
    const found = await youtubePreview(url);
    if (kept.size >= KEPT_MAX) kept.clear();
    // A miss is kept too: a private video stays private for this visit.
    kept.set(url, found ? { title: found.title, thumbnailUrl: found.thumbnailUrl, durationSeconds: found.durationSeconds } : null);
  }
  return NextResponse.json({ preview: kept.get(url) ?? null });
}
