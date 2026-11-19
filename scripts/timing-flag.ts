/**
 * Flags ayat whose follow-along start is worth a person's ear, into
 * Settings → Check timings → To check (TimingFeedback, verdict "check").
 *
 * The owner hears what probes miss — a 40 ms clipped "wa" — but has no time
 * for ayah-by-ayah sweeps (Nov 2026: "u bring me what i need to test"). So a
 * machine narrows it: each ayah's voice onset is measured on the audio
 * (voiceOnsetNear: the first sustained syllable after the pause before the
 * stored start) and compared with where the app lights it — the stored start
 * less the route's lead. Lit more than LATE_FLAG_SECONDS after the voice is
 * flagged (the owner's first verdicts: 30 ms late was fine, 40-80 ms
 * clipped); so is lit more than EARLY_LIT_SECONDS before it.
 *
 * The measure was chosen against exact truth (`pnpm timings:bench judge`):
 * the onsetNear rule this used until Nov 2026 caught 3 of 7 late starts and
 * 29 of 110 early ones while raising 87 false alarms in 858 right ones — most
 * of To check was noise, and most real lateness never reached it. This one
 * caught 7, 109 and raised 13.
 *
 * Only aligner-made timelines (forced, whisper): mp3quran's published ones
 * are theirs. Never replaces a verdict the owner gave.
 *
 *   pnpm timings:flag [trackId…] [--top N] [--apply]
 */
import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { parseAyahTimeline } from "@/lib/ayah-timeline";
import {
  EARLY_LIT_SECONDS,
  SERVED_LEAD_SECONDS,
  loudnessEnvelopeOfStored as envelope,
  voiceOnsetNear,
} from "@/lib/audio-onset";

const LATE_FLAG_SECONDS = 0.03;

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
      const onset = voiceOnsetNear(env, x.startSeconds);
      if (onset === null) continue;
      const lit = x.startSeconds - SERVED_LEAD_SECONDS;
      const late = lit - onset;
      const why = late > LATE_FLAG_SECONDS ? `lit ${late.toFixed(2)}s after it starts`
        : -late > EARLY_LIT_SECONDS ? `lit ${(-late).toFixed(2)}s before it starts` : null;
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
