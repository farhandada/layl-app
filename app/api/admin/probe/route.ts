import { ownerOnly } from "@/lib/owner-only";
import { expandShareLink } from "@/lib/instagram-share";
import { NextResponse } from "next/server";
import { z } from "zod";
import { ExtractError, probe, validateSourceUrl } from "@/lib/extract";
import { findTrackFromSource } from "@/lib/source-lookup";
import { extractReciter } from "@/lib/extract-reciter";
import {
  hasQuranicContext,
  parseTitle,
  type ParsedTitle,
} from "@/lib/parse-title";
import { prisma } from "@/lib/prisma";
import { youtubePreview } from "@/lib/youtube-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Body = z.object({ url: z.string().trim().min(1) });

/**
 * The title field is the surah name and nothing else. The source's own title
 * is noise — placeholders, channel branding, emoji, upload dates — and the
 * ayah range has its own field, so it isn't repeated here. Null when no single
 * surah was identified, leaving the user to fill it in rather than inheriting
 * whatever the video happened to be called.
 */
function suggestedTitleFor(passage: ParsedTitle): string | null {
  return passage.surahName;
}

/**
 * Dev-facing account of what each field was filled from, or why it wasn't.
 *
 * Reading autofill bugs out of the form alone means guessing which of four
 * heuristics misfired; this makes the answer immediate. Server-side only, and
 * silent in production.
 */
function logProbe(url: string, fields: Record<string, unknown>): void {
  if (process.env.NODE_ENV === "production") return;

  const lines = Object.entries(fields).map(
    ([key, value]) => `    ${key.padEnd(11)}${String(value ?? "no match")}`,
  );
  console.log(`\n[probe] ${url}\n${lines.join("\n")}\n`);
}

/**
 * Everything the form fills itself in from, worked out from a link's title,
 * caption and uploader.
 *
 * Shared by both exits below, because the queue is reached only when *this
 * server* couldn't download the link — not because the link is any less
 * readable. A blocked link whose metadata came from the YouTube Data API gets
 * the same surah parse, the same reciter rules and the same suggestions as one
 * yt-dlp read directly; anything less would be a second, quietly worse Add
 * form for exactly the links that always take the slow path.
 */
async function describeSource(source: {
  title: string;
  description: string | null;
  uploader: string | null;
  sourceUrl: string;
}) {
  const [existing, knownReciters] = await Promise.all([
    // Tell the user up front if this link is already in the library. A split
    // source has several rows, so this finds the first rather than the one.
    findTrackFromSource(source.sourceUrl),
    // The honorific rides along so a detected title can be compared against
    // the one already stored, without a second query once a name matches.
    prisma.reciter.findMany({
      select: { id: true, name: true, honorific: true },
    }),
  ]);

  // Surah and ayah read the caption as well as the title — Instagram puts
  // everything there.
  const passage = parseTitle(source.title, source.description);

  // The reciter is worked out separately. The uploader is not a blind
  // fallback: most channel names are brands, and filling the field with one
  // is exactly how junk reciter profiles got created. extractReciter accepts
  // a channel name only when it reads as a person's, and reads the
  // description only through an honorific and only as a suggestion the user
  // has to accept.
  const reciter = extractReciter({
    title: source.title,
    channel: source.uploader,
    description: source.description,
    knownReciters,
    looksQuranic:
      passage.surahNumber !== null ||
      hasQuranicContext(source.title, source.description),
  });

  const detected = {
    ...passage,
    reciterName: reciter?.name ?? null,
    reciterId: reciter?.existingId ?? null,
    reciterSource: reciter?.source ?? null,
    /**
     * The title the source addressed this reciter by, and the one already on
     * their profile when they have one.
     *
     * Both are sent rather than a comparison, because the client needs the
     * two words themselves to ask the question — "the caption says Sheikh,
     * you have Qari" — and because the answer is only meaningful while the
     * *detected* reciter is the one still selected in the form.
     */
    reciterHonorific: reciter?.honorific ?? null,
    reciterCurrentHonorific:
      knownReciters.find((r) => r.id === reciter?.existingId)?.honorific ?? null,
    /**
     * Whether the client may apply this itself. When true it is offered as a
     * prompt instead, so nothing creates a reciter profile without a tap.
     */
    reciterNeedsConfirmation: reciter?.needsConfirmation ?? false,
  };

  logProbe(source.sourceUrl, {
    title: suggestedTitleFor(passage),
    reciter: reciter
      ? `"${reciter.name}" via ${reciter.source} — ` +
        (reciter.existingId ? "existing reciter" : "new") +
        (reciter.needsConfirmation ? ", needs confirming" : ", auto-applied")
      : "no match — left blank",
    honorific: reciter ? (reciter.honorific ?? "none in the source") : undefined,
    surah: passage.trace.surah,
    ayah: passage.trace.ayah,
    candidates: passage.candidates.length,
  });

  return { existing, detected, suggestedTitle: suggestedTitleFor(passage) };
}

/**
 * What the form can offer for a link this server was refused.
 *
 * The download is what YouTube blocks by address; its metadata is readable
 * either way — the Data API doesn't judge the caller's IP, and its keyless
 * fallback doesn't either. So a blocked link still arrives at the form with a
 * title, a surah and a reciter suggestion to correct before queueing, instead
 * of as a bare URL that only becomes legible after the worker has run.
 *
 * Null whenever nothing could be read, which stays an ordinary outcome: the
 * queue takes a link with no labels at all, and the worker fills in what it
 * can from its own probe.
 */
async function queueableMetadata(rawUrl: string) {
  let sourceUrl: string;
  try {
    sourceUrl = validateSourceUrl(rawUrl);
  } catch {
    return null;
  }

  const preview = await youtubePreview(sourceUrl);
  if (!preview) return null;

  return {
    preview: { ...preview, sourceUrl },
    ...(await describeSource({
      title: preview.title,
      description: preview.description,
      uploader: preview.channel,
      sourceUrl,
    })),
  };
}

export async function POST(req: Request) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "A link is required" }, { status: 400 });
  }

  // An Instagram /share/ address becomes its reel's before anything reads it.
  const url = await expandShareLink(parsed.data.url);
  try {
    const result = await probe(url);

    return NextResponse.json({
      ...result,
      ...(await describeSource({
        title: result.title,
        description: result.description,
        uploader: result.uploader,
        sourceUrl: result.sourceUrl,
      })),
    });
  } catch (err) {
    if (err instanceof ExtractError) {
      // A bot check means this server can't reach the link but the worker on
      // a residential connection can, so the form offers the queue instead of
      // the failure. Everything else is a real dead end and stays one.
      if (err.botCheck !== true) {
        return NextResponse.json(
          { error: err.message, queueable: false },
          { status: 400 },
        );
      }

      return NextResponse.json(
        {
          error: err.message,
          queueable: true,
          ...((await queueableMetadata(url)) ?? {}),
        },
        { status: 400 },
      );
    }
    console.error("probe failed", err);
    return NextResponse.json({ error: "Probe failed" }, { status: 500 });
  }
}
