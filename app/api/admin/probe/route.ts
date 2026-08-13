import { NextResponse } from "next/server";
import { z } from "zod";
import { ExtractError, probe } from "@/lib/extract";
import { extractReciter } from "@/lib/extract-reciter";
import {
  hasQuranicContext,
  parseTitle,
  type ParsedTitle,
} from "@/lib/parse-title";
import { prisma } from "@/lib/prisma";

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

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "A link is required" }, { status: 400 });
  }

  try {
    const result = await probe(parsed.data.url);

    const [existing, knownReciters] = await Promise.all([
      // Tell the user up front if this link is already in the library. A split
      // source has several rows, so this finds the first rather than the one.
      prisma.track.findFirst({
        where: { sourceUrl: result.sourceUrl },
        select: { id: true, title: true },
        orderBy: { sourceStartSeconds: "asc" },
      }),
      // The honorific rides along so a detected title can be compared against
      // the one already stored, without a second query once a name matches.
      prisma.reciter.findMany({
        select: { id: true, name: true, honorific: true },
      }),
    ]);

    // Surah and ayah read the caption as well as the title — Instagram puts
    // everything there.
    const passage = parseTitle(result.title, result.description);

    // The reciter is worked out separately. The uploader is not a blind
    // fallback: most channel names are brands, and filling the field with one
    // is exactly how junk reciter profiles got created. extractReciter accepts
    // a channel name only when it reads as a person's, and reads the
    // description only through an honorific and only as a suggestion the user
    // has to accept.
    const reciter = extractReciter({
      title: result.title,
      channel: result.uploader,
      description: result.description,
      knownReciters,
      looksQuranic:
        passage.surahNumber !== null ||
        hasQuranicContext(result.title, result.description),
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
        knownReciters.find((r) => r.id === reciter?.existingId)?.honorific ??
        null,
      /**
       * Whether the client may apply this itself. When true it is offered as a
       * prompt instead, so nothing creates a reciter profile without a tap.
       */
      reciterNeedsConfirmation: reciter?.needsConfirmation ?? false,
    };

    logProbe(result.sourceUrl, {
      title: suggestedTitleFor(passage),
      reciter: reciter
        ? `"${reciter.name}" via ${reciter.source} — ` +
          (reciter.existingId ? "existing reciter" : "new") +
          (reciter.needsConfirmation ? ", needs confirming" : ", auto-applied")
        : "no match — left blank",
      honorific: reciter
        ? (reciter.honorific ?? "none in the source")
        : undefined,
      surah: passage.trace.surah,
      ayah: passage.trace.ayah,
      candidates: passage.candidates.length,
    });

    const suggestedTitle = suggestedTitleFor(passage);

    return NextResponse.json({ ...result, existing, detected, suggestedTitle });
  } catch (err) {
    if (err instanceof ExtractError) {
      // A bot check means this server can't reach the link but the worker on
      // a residential connection can, so the form offers the queue instead of
      // the failure. Everything else is a real dead end and stays one.
      return NextResponse.json(
        { error: err.message, queueable: err.botCheck === true },
        { status: 400 },
      );
    }
    console.error("probe failed", err);
    return NextResponse.json({ error: "Probe failed" }, { status: 500 });
  }
}
