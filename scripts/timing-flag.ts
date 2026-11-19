/**
 * Flags ayat whose follow-along start is worth a person's ear, into
 * Settings → Check timings → To check (TimingFeedback, verdict "check").
 *
 * The owner hears what probes miss — a 40 ms clipped "wa" — but has no time
 * for ayah-by-ayah sweeps (Nov 2026: "u bring me what i need to test"). So a
 * machine narrows it: each ayah's own onset is measured on the audio (10 ms
 * RMS frames; the quietest frame in the 0.8 s before the start, then the
 * first frame 8 dB above it) and compared with where the app lights it — the
 * stored start less the route's ONSET_LEAD. An ayah lit more than
 * LATE_FLAG_SECONDS after its own sound began is flagged; so is one lit more
 * than EARLY_FLAG_SECONDS before it, which would show an ayah before it's
 * recited. Measured on the first two the owner judged: 30 ms late read as
 * fine, 40-80 ms as clipped — before the lead, which covers those.
 *
 * Only aligner-made timelines (forced, whisper): mp3quran's published ones
 * are theirs. Never replaces a verdict the owner gave.
 *
 *   pnpm timings:flag [trackId…] [--top N] [--apply]
 */
import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { parseAyahTimeline } from "@/lib/ayah-timeline";
import { loudnessEnvelopeOfStored as envelope, onsetNear } from "@/lib/audio-onset";

/** Mirrors ONSET_LEAD_SECONDS in app/api/tracks/[id]/ayat/route.ts. */
const SERVED_LEAD = 0.12;
const LATE_FLAG_SECONDS = 0.1;
const EARLY_FLAG_SECONDS = 0.35;

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const topIdx = args.indexOf("--top");
  const top = topIdx >= 0 ? Number(args[topIdx + 1]) : 12;
  let ids = args.filter((a, i) => !a.startsWith("--") && !(topIdx >= 0 && i === topIdx + 1));
  if (ids.length === 0) {
    const states = await prisma.trackState.findMany({
      where: { accountId: "owner", playCount: { gt: 0 } },
      orderBy: { playCount: "desc" },
      take: top,
      select: { trackId: true },
    });
    ids = states.map((s) => s.trackId);
  }

  let flagged = 0;
  for (const id of ids) {
    const t = await prisma.track.findUnique({
      where: { id },
      select: { title: true, audioUrl: true, originalAudioUrl: true, ayahTimings: true, reciter: { select: { name: true } } },
    });
    const tl = t && parseAyahTimeline(t.ayahTimings);
    if (!t || !tl || tl.method === "published") continue;
    // Stored times are offsets into the original.
    const env = await envelope(t.originalAudioUrl ?? t.audioUrl);
    const verdicts = new Map(
      (await prisma.timingFeedback.findMany({ where: { trackId: id }, select: { ayah: true, verdict: true } }))
        .map((r) => [r.ayah, r.verdict]),
    );
    const out: string[] = [];
    for (const x of tl.timings) {
      if (x.ayah === 0) continue;
      const onset = onsetNear(env, x.startSeconds);
      if (onset === null) continue;
      const lit = x.startSeconds - SERVED_LEAD;
      const late = lit - onset;
      const why = late > LATE_FLAG_SECONDS ? `lit ${late.toFixed(2)}s after it starts`
        : -late > EARLY_FLAG_SECONDS ? `lit ${(-late).toFixed(2)}s before it starts` : null;
      if (!why) continue;
      const prior = verdicts.get(x.ayah);
      if (prior && prior !== "check") continue;
      out.push(`  ayah ${x.ayah} at ${x.startSeconds.toFixed(2)}s: ${why}`);
      flagged++;
      if (apply) {
        await prisma.timingFeedback.upsert({
          where: { trackId_ayah: { trackId: id, ayah: x.ayah } },
          create: { trackId: id, ayah: x.ayah, verdict: "check", startSeconds: lit, endSeconds: x.endSeconds, method: tl.method },
          update: { verdict: "check", startSeconds: lit, endSeconds: x.endSeconds, method: tl.method },
        });
      }
    }
    console.log(`${t.title} — ${t.reciter.name} [${tl.method}]: ${out.length} flagged`);
    if (out.length) console.log(out.join("\n"));
  }
  console.log(`\n${flagged} ayat ${apply ? "put in To check" : "would be flagged (dry run)"}`);
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
