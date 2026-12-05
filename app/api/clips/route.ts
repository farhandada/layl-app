import { NextResponse } from "next/server";
import { z } from "zod";
import { requestAccount } from "@/lib/account";
import { getClipFeed } from "@/lib/clip-feed";
import { prisma } from "@/lib/prisma";
import { themeOfPassage } from "@/lib/quran-themes";

export const runtime = "nodejs";

/**
 * More of Discover's feed. `seen` is the recitations the phone has been
 * shown, comma-separated, so the next page is not the last one again.
 * `only=following` is the Following tab: reciters the account follows.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const seen = (url.searchParams.get("seen") ?? "").split(",").filter(Boolean).slice(0, 200);
  const following = url.searchParams.get("only") === "following";
  // Development only (lib/clip-audio.ts): "33:35" puts that ayah's passage
  // first. DEV_CLIP does the same for a first page with no ?clip, which is
  // how a Home Screen app in the Simulator gets one: it can't be given an
  // address.
  const wanted = url.searchParams.get("clip") ?? (seen.length === 0 ? process.env.DEV_CLIP : null);
  const asked = process.env.NODE_ENV === "development" ? /^(\d{1,3}):(\d{1,3})$/.exec(wanted ?? "") : null;
  const pick = asked ? { surah: Number(asked[1]), ayah: Number(asked[2]) } : undefined;
  return NextResponse.json({ clips: await getClipFeed({ seen, following, pick }) });
}

const Body = z.object({
  trackId: z.string().min(1),
  kind: z.enum(["heard", "skipped", "liked"]),
  // The passage, so its theme can be counted too; a phone on an older
  // build sends none and only the reciter is counted.
  ayahFrom: z.number().int().min(1).max(286).optional(),
  ayahTo: z.number().int().min(1).max(286).optional(),
});

/**
 * What the feed noticed: a clip heard through, or swiped past in its first
 * seconds. Counted per reciter for the signed-in account only (ClipTaste),
 * and read back by nothing but the feed's own draw. The passage's theme
 * (lib/quran-themes.ts) is counted the same way (ClipThemeTaste), and so is
 * a like — a heart or Continue full surah — which says nothing new about
 * the reciter (the heart is already a Favorite) and is kept for the theme
 * alone. Fire-and-forget, as
 * /api/plays is: the phone doesn't wait on it and a lost one costs nothing.
 */
export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const { trackId, kind, ayahFrom, ayahTo } = parsed.data;
  const { accountId } = await requestAccount(req);
  const track = await prisma.track.findFirst({
    where: { id: trackId, publishedAt: { not: null } },
    select: { reciterId: true, surahNumber: true },
  });
  if (!track) return NextResponse.json({ error: "Track not found" }, { status: 404 });

  if (kind !== "liked") {
    await prisma.clipTaste.upsert({
      where: { accountId_reciterId: { accountId, reciterId: track.reciterId } },
      create: { accountId, reciterId: track.reciterId, [kind]: 1 },
      update: { [kind]: { increment: 1 } },
    });
  }
  const theme =
    track.surahNumber && ayahFrom && ayahTo && ayahTo >= ayahFrom
      ? themeOfPassage(track.surahNumber, ayahFrom, ayahTo)
      : null;
  // No theme read with confidence for the passage: nothing is counted.
  if (theme) {
    await prisma.clipThemeTaste.upsert({
      where: { accountId_theme: { accountId, theme } },
      create: { accountId, theme, [kind]: 1 },
      update: { [kind]: { increment: 1 } },
    });
  }
  return NextResponse.json({ ok: true });
}
