import { NextResponse } from "next/server";
import { z } from "zod";
import { requestAccount } from "@/lib/account";
import { getClipFeed } from "@/lib/clip-feed";
import { afterListen, FULL_STAY_SECONDS, QUICK_SECONDS } from "@/lib/clip-rank";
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
  // "left" is the feed since Dec 13 2026: how long the passage was played
  // when it was left. "heard" and "skipped" are a phone on an older build.
  kind: z.enum(["left", "heard", "skipped", "liked"]),
  /** For "left": seconds of the passage played, and how long it runs. */
  seconds: z.number().min(0).max(3600).optional(),
  length: z.number().min(0).max(3600).optional(),
  /** What an earlier report of this same visit already said (the app was left and come back to). */
  sent: z.number().min(0).max(3600).optional(),
  // The passage, so its theme can be counted too; a phone on an older
  // build sends none and only the reciter is counted.
  ayahFrom: z.number().int().min(1).max(286).optional(),
  ayahTo: z.number().int().min(1).max(286).optional(),
});

/**
 * What the feed noticed of a passage: how long it was played before it was
 * left. Counted per reciter for the signed-in account only (ClipTaste, as
 * lib/clip-rank.ts `afterListen` scores it), and read back by nothing but
 * that account's own draw. The passage's theme (lib/quran-themes.ts) is
 * counted as it always was (ClipThemeTaste): heard to its end, or swiped
 * past in its first seconds, and nothing for a listen between. So is a
 * like — a heart or Continue full surah — which is kept for the theme alone
 * (the heart is already a Favorite, and the draw reads that). Fire-and-
 * forget, as /api/plays is: the phone doesn't wait on it and a lost one
 * costs nothing.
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

  // An older build's two events, as the listen they were.
  const length = kind === "left" ? (parsed.data.length ?? 0) : FULL_STAY_SECONDS;
  const seconds =
    kind === "left" ? (parsed.data.seconds ?? 0) : kind === "heard" ? FULL_STAY_SECONDS : kind === "skipped" ? 1 : 0;
  const already = kind === "left" ? (parsed.data.sent ?? 0) : 0;
  // What the theme is told: the passage to its end, or swiped past — once
  // a visit, so not again where an earlier report had it at its end.
  const themeKind =
    kind !== "left"
      ? kind
      : seconds < QUICK_SECONDS
        ? already > 0 ? null : "skipped"
        : seconds >= length - 1 && already < length - 1
          ? "heard"
          : null;

  if (kind !== "liked" && seconds > already) {
    const where = { accountId_reciterId: { accountId, reciterId: track.reciterId } };
    // Read, score, write under the row's lock: one slide is left at a time,
    // but a swipe and the page hiding can post together.
    await prisma.clipTaste.createMany({ data: [{ accountId, reciterId: track.reciterId }], skipDuplicates: true });
    await prisma.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<{ stay: number; pass: number; quickRun: number; at: Date }[]>`
        SELECT "stay", "pass", "quickRun", "at" FROM "ClipTaste"
        WHERE "accountId" = ${accountId} AND "reciterId" = ${track.reciterId} FOR UPDATE`;
      if (!row) return;
      const now = Date.now();
      const next = afterListen({ ...row, at: row.at.getTime() }, seconds, length, now, already);
      await tx.clipTaste.update({
        where,
        data: {
          stay: next.stay,
          pass: next.pass,
          quickRun: next.quickRun,
          at: new Date(now),
          ...(themeKind === "skipped" ? { skipped: { increment: 1 } } : themeKind === "heard" ? { heard: { increment: 1 } } : {}),
        },
      });
    });
  }
  const theme =
    themeKind && track.surahNumber && ayahFrom && ayahTo && ayahTo >= ayahFrom
      ? themeOfPassage(track.surahNumber, ayahFrom, ayahTo)
      : null;
  // No theme read with confidence for the passage: nothing is counted.
  if (theme && themeKind) {
    await prisma.clipThemeTaste.upsert({
      where: { accountId_theme: { accountId, theme } },
      create: { accountId, theme, [themeKind]: 1 },
      update: { [themeKind]: { increment: 1 } },
    });
  }
  return NextResponse.json({ ok: true });
}
