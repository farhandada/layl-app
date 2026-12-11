/**
 * Runs queued YouTube/TikTok/Instagram imports from a residential connection.
 *
 * The deployed app can't do this itself: YouTube challenges every yt-dlp call
 * — probe, detection and download alike — from a datacenter IP, and there is
 * no free, durable way around that (see the ImportJob model in
 * prisma/schema.prisma for the full reasoning). Paste a link into the app
 * from anywhere; it lands in the queue; this script, run on a machine with an
 * ordinary home connection, claims it, does the fetch, and writes straight to
 * the production database and storage — the same pipeline the direct import
 * route uses, just run from a different address.
 *
 * Needs production credentials, not the local-dev ones in .env — copy
 * .env.worker.example to .env.worker and fill in the deployed Neon
 * DATABASE_URL and the R2 credentials. Never commit .env.worker.
 *
 *   pnpm import:worker            # polls until Ctrl+C
 *   pnpm import:worker --once     # claims and runs a single job, then exits
 *   pnpm import:worker --drain    # runs everything queued, then exits
 *   … --reciter=<id>              # only that reciter's jobs, with either of the above
 *
 * `--drain` is what the launchd agent runs (see scripts/import-worker-agent.sh).
 * A periodic run that took one job would clear a queue of five over five
 * wake-ups, which for anyone else sharing the library reads as links being
 * imported at random.
 */
// Must come first — it populates the environment the imports below read as
// they load. See the file itself for why it isn't just a call in this body.
import "./load-worker-env";

import {
  ExtractError,
  QueuedImportBody,
  ImportRejectedError,
  runImportPipeline,
  StorageQuotaExceededError,
} from "@/lib/import-pipeline";
import { parseTitle } from "@/lib/parse-title";
import { runUploadPipeline, type UploadBody } from "@/lib/upload-pipeline";
import { alignTrack } from "@/lib/align-track";
import { trimPartialAyat } from "@/lib/trim-partial-ayat";
import { deleteObject, getObject, sweepUnaccountedStaging } from "@/lib/storage";
import { stagedKeyIsReferenced } from "@/lib/staged-upload";
import { AudioExtractionError, extractAudioTrack } from "@/lib/video-audio";
import { probe } from "@/lib/extract";
import { prisma } from "@/lib/prisma";
import { failAbandoned } from "@/lib/abandoned-jobs";
import { askSiteToTell, postIfClean } from "@/lib/tester-post";
import { recordSourceCredit } from "@/lib/source-credit";

const POLL_INTERVAL_MS = 20_000;
// A worker that died mid-job leaves its claim behind; see lib/abandoned-jobs.ts.

const ONCE = process.argv.includes("--once");
const DRAIN = process.argv.includes("--drain");
// Only this reciter's jobs, so a fresh batch can run ahead of an older backlog
// without touching anyone's queue position. Unset means everything, oldest first.
const ONLY_RECITER = process.argv.find((a) => a.startsWith("--reciter="))?.slice("--reciter=".length);

/**
 * Reads one claimable row, then claims it with a compare-and-swap update so
 * two workers polling at once can't both run it — matters more for the
 * restart case (an old worker's stale claim) than for real concurrency, since
 * this is a single-admin app, but it's the same cost either way.
 */
async function failAbandonedJobs() {
  const count = await failAbandoned();
  if (count > 0) console.log(`[worker] marked ${count} abandoned job(s) failed`);
}

/**
 * Removes direct uploads whose confirm never came — see sweepUnaccountedStaging.
 * Once per run, and never fatal: it is housekeeping, not the job.
 */
async function sweepStaging() {
  try {
    const removed = await sweepUnaccountedStaging(stagedKeyIsReferenced);
    if (removed > 0) console.log(`[worker] removed ${removed} staged upload(s) no job claimed`);
  } catch (err) {
    console.warn(`[worker] staging sweep failed — ${(err as Error).message}`);
  }
}

async function claimNext() {
  await failAbandonedJobs();

  const candidate = await prisma.importJob.findFirst({
    where: { status: "queued", ...(ONLY_RECITER ? { reciterId: ONLY_RECITER } : {}) },
    orderBy: { createdAt: "asc" },
  });
  if (!candidate) return null;

  const claimedAt = new Date();
  const claim = await prisma.importJob.updateMany({
    where: { id: candidate.id, status: candidate.status, claimedAt: candidate.claimedAt },
    data: { status: "claimed", claimedAt, error: null },
  });
  if (claim.count === 0) return null;

  // This run's own claim time, which every later write checks against.
  return { ...candidate, status: "claimed", claimedAt };
}

/**
 * Writes a job's outcome only while this run still holds it. A job that ran
 * past STALE_CLAIM_MINUTES is failed by the Add screen's poll, and Retry
 * queues it again for another worker; the first run finishing afterwards used
 * to write over the second — flipping its "done" to a failure, or failing a
 * link import on the unique key with the track already there. False when the
 * claim was lost, so the caller leaves the staged file for the run that has it.
 */
async function settle(
  job: { id: string; claimedAt: Date | null },
  data: { status: "done" | "failed"; trackId?: string; error: string | null },
): Promise<boolean> {
  const { count } = await prisma.importJob.updateMany({
    // "failed" too: the Add screen fails a claim that looks abandoned (a Mac
    // that slept through it), and a run that wakes and finishes should still
    // record the track it made — or Retry files it again. A Retry clears
    // claimedAt and a new claim sets a new one, so this time alone tells a
    // superseded run apart.
    where: { id: job.id, status: { in: ["claimed", "failed"] }, claimedAt: job.claimedAt },
    data,
  });
  if (count === 0) {
    console.error(`[worker] lost the claim on job ${job.id}; leaving it to the run that has it`);
  }
  return count > 0;
}

type Job = NonNullable<Awaited<ReturnType<typeof claimNext>>>;

/** A rejection worth showing the user, as opposed to a bug worth a stack trace. */
function isExpected(err: unknown): err is ImportRejectedError | ExtractError | StorageQuotaExceededError {
  return (
    err instanceof ImportRejectedError ||
    err instanceof ExtractError ||
    err instanceof StorageQuotaExceededError
  );
}


/**
 * An ayah only partly recited at either end comes off (lib/trim-partial-ayat.ts),
 * best effort.
 *
 * Before a tester's recitation is posted, because it can change what is
 * posted: it re-renders the audio, refiles the range, or takes a clip with no
 * whole ayah out to Needs tagging. And before alignment, so the timeline is
 * measured on the ayat that stay.
 *
 * Called after the job is already marked done, and swallows everything, like
 * alignment below: it sits inside the job's try block, and a throw would turn
 * a completed import into a failed one to be retried.
 */
async function trimImported(trackId: string, title: string) {
  try {
    const trimmed = await trimPartialAyat(trackId);
    if (trimmed.kind === "trimmed") {
      console.log(
        `[partial-ayat] "${title}" — now ${trimmed.range.ayahStart}-${trimmed.range.ayahEnd}` +
          (trimmed.head ? `; head: ${trimmed.head.detail}` : "") +
          (trimmed.tail ? `; tail: ${trimmed.tail.detail}` : ""),
      );
    } else if (trimmed.kind === "noWholeAyah") {
      console.log(`[partial-ayat] "${title}" — no whole ayah, held in Needs tagging: ${trimmed.found.unsure.join("; ")}`);
    } else if (trimmed.kind === "whole" && trimmed.note) {
      console.log(`[partial-ayat] "${title}" — left as is: ${trimmed.note}`);
    }
  } catch (err) {
    console.error(`[partial-ayat] "${title}" — errored`, err);
  }
}

/**
 * Follow-along for a track that is already in the library, best effort.
 *
 * Its own pass, after every waiting job has been imported and posted
 * (`main`), not inside the job: a recitation is something to listen to the
 * moment it is stored, and follow-along and word by word are a plus that
 * arrives later (Dec 11 2026, the owner's pick). Run inside the job it was
 * ~65% of the worker's time on the job measured (Ta-Ha, 21 min: 19.5 min to
 * import, then 36.5 min of trim and alignment before the post decision), and
 * every job behind it waited too.
 *
 * Swallows everything: the import has succeeded and the timeline is an extra.
 * Runs here rather than inside the pipelines because they are also called
 * from request handlers, where this would hold an HTTP connection open for
 * minutes of whisper. Anything it skips, including a drain that stops before
 * reaching it, is recoverable with `pnpm ayat:align <trackId>`.
 */
async function alignImported(trackId: string, title: string) {
  try {
    const result = await alignTrack(trackId);
    if (result.ok) {
      console.log(
        `[align] "${title}" — ayat ${result.firstAyah}-${result.lastAyah}, ` +
          `coverage ${result.coverage.toFixed(3)}, timed by ${result.method}`,
      );
    } else {
      console.log(`[align] "${title}" — no timeline: ${result.reason}`);
    }
  } catch (err) {
    console.error(`[align] "${title}" — errored`, err);
  }
}

/**
 * Who posted it, for Credits (lib/source-credit.ts). Best effort, like
 * alignment: a failure leaves Credits naming the platform alone until
 * `pnpm sources:credits` asks again.
 */
async function creditSource(sourceUrl: string) {
  try {
    // Keyed by the track's own stored link, which Credits looks it up by.
    const credit = await recordSourceCredit(sourceUrl);
    console.log(`[credit] ${credit.channel ?? "(no account)"}${credit.reachable ? "" : " — unreachable"}`);
  } catch (err) {
    console.warn(`[credit] skipped — ${(err as Error).message}`);
  }
}

/**
 * Tracks imported this run that still want follow-along, aligned by `main`
 * once nothing is waiting to be imported. Every track an import made, not
 * only the first: a split recording comes back as several, and until Nov 2026
 * only the first piece was aligned. One at a time: each is a whole whisper run.
 */
const awaitingAlignment: { id: string; title: string }[] = [];

/**
 * What a finished job does next, in the order that gets a recitation to
 * listeners soonest: trim partial ayat (it can change what is posted), post
 * it, and leave follow-along for the second pass.
 */
async function afterImport(job: Job, tracks: { id: string; title: string }[]) {
  for (const t of tracks) await trimImported(t.id, t.title);
  await postForTester(job, tracks);
  awaitingAlignment.push(...tracks);
}

/**
 * A recitation a tester sent with its reciter goes up now if every check
 * passed, and keeps its draft for the owner if any didn't
 * (lib/tester-post.ts). After the partial-ayat trim, which may have sent it
 * to Needs tagging; before follow-along, which changes nothing it checks
 * (alignTrack writes only `ayahTimings`). Never fatal: the import is done
 * either way.
 */
async function postForTester(job: Job, tracks: { id: string; title: string }[]) {
  try {
    const check = await postIfClean(job, tracks);
    if (!check) return;
    if (check.post) {
      console.log(`[tester] posted "${tracks[0].title}"`);
      await askSiteToTell();
    } else {
      console.log(`[tester] kept as a draft for a look — ${check.why}`);
    }
  } catch (err) {
    console.error("[tester] couldn't decide whether to post", err);
  }
}

async function runJob(job: Job): Promise<void> {
  // An uploaded file and a link are the same job to the queue and different
  // work to do: one is already bytes in storage, the other has to be fetched
  // from a site that may not want us. They diverge here and nowhere else.
  if (job.uploadKey) return runUploadJob(job);

  console.log(`\n[import] ${job.sourceUrl}`);

  const options = (job.options as Record<string, unknown> | null) ?? {};

  // What the Add form would have filled in from a probe, had the probe not
  // been the thing that failed. Done here rather than left undone because a
  // cover has no second chance: detection can still name an untitled track
  // from the audio, but nothing downstream will ever go looking for artwork.
  //
  // Never fatal. A probe that fails here means the download is about to fail
  // too, and the pipeline reports that far better than a bare probe error.
  const prefill: Record<string, unknown> = {};
  if (options.title === undefined || options.thumbnailUrl === undefined) {
    try {
      const probed = await probe(job.sourceUrl!);
      if (options.thumbnailUrl === undefined) prefill.thumbnailUrl = probed.thumbnailUrl;
      if (options.title === undefined) {
        // The surah name and nothing else, matching the probe route: a video's
        // own title is branding, emoji and upload dates. Left unset when no
        // single surah is named, for detection to answer from the audio.
        const surahName = parseTitle(probed.title, probed.description).surahName;
        if (surahName) prefill.title = surahName;
      }
    } catch (err) {
      console.warn(`[import] probe failed, continuing without it — ${(err as Error).message}`);
    }
  }

  // job.options was stored as exactly the rest of the Add form's body (see
  // app/api/admin/import-jobs/route.ts), so reassembling it and re-validating
  // against the same schema is what "the worker hands it straight back"
  // means — no separate parsing logic to drift from the direct import route.
  const body = QueuedImportBody.safeParse({
    url: job.sourceUrl ?? "",
    reciterId: job.reciterId ?? undefined,
    reciterName: job.reciterName ?? undefined,
    ...options,
    ...prefill,
  });
  if (!body.success) {
    const message = body.error.issues[0]?.message ?? "Invalid job";
    await settle(job, { status: "failed", error: message });
    console.error(`[import] rejected — malformed job: ${message}`);
    return;
  }

  try {
    // Held as a draft unless the form already named the surah.
    //
    // The rule this softens is about *surahs*: detection named the wrong one
    // on three imports in a row, one at 0.9 confidence, so an unattended guess
    // was never allowed to become a label in front of everyone. That reasoning
    // holds exactly as far as it goes — where nobody chose the surah, this
    // still drafts.
    //
    // But a surah picked on the phone was picked by a person, and the pipeline
    // already prefers it over detection's (see `body.surahNumber ??` in
    // runImportPipeline). What's left for detection to fill is the ayah range
    // *within* a surah a human already committed to, which is the smaller
    // claim, and one `needsReview` is built to hold back on its own when the
    // score is under the bar. Drafting on top of that hides a track whose one
    // uncertain field is already flagged — so the recitation sits invisible
    // for minutes over a range that was optional to begin with.
    const surahChosenOnTheForm = body.data.surahNumber != null;
    const result = await runImportPipeline(job.sourceUrl!, body.data, {
      holdForReview: !surahChosenOnTheForm,
    });
    await settle(job, { status: "done", trackId: result.track.id, error: null });
    console.log(`[import] done — "${result.track.title}" (${result.track.id})`);
    if (result.track.sourceUrl) await creditSource(result.track.sourceUrl);
    await afterImport(job, result.tracks);
  } catch (err) {
    // The reason travels with the failure, as uploads' already does: an An-Naml
    // import in Nov 2026 said only "Import failed" on the phone while the
    // cause (Neon dropping the connection mid-job) sat in a log on this Mac.
    const message = isExpected(err)
      ? err.message
      : `Import failed: ${((err as Error)?.message ?? "unknown error").split("\n")[0].slice(0, 200)}`;
    await settle(job, { status: "failed", error: message });
    console.error(`[import] failed — ${message}`);
    if (!isExpected(err)) console.error(err);
  }
}


/**
 * Runs an upload the deployed app took but couldn't check.
 *
 * The deployed app stages the bytes in storage and queues the job because it
 * cannot run whisper in any useful time: the VM is a quarter-vCPU at baseline
 * and was measured transcribing 30 seconds of audio in 337, which puts a single
 * 60-second gate sample past its own ten-minute timeout. Here the file is
 * pulled back down and put through the identical pipeline the upload route runs
 * when whisper *is* usable.
 *
 * The staged copy is deleted once the job has an answer — a track, or a
 * refusal on the audio's merits. It exists only to carry bytes from the phone
 * to this machine, and a staging object that outlives its job is storage
 * nobody is accounting for. The one exception is a failure that says nothing
 * about the audio (a crash, a dead child process): there the file is kept so
 * Retry on the phone has something to retry, and removing the job from the
 * queue deletes it (app/api/admin/import-jobs).
 */
async function runUploadJob(job: Job): Promise<void> {
  console.log(`\n[upload] ${job.uploadName ?? job.uploadKey}`);

  const options = (job.options as Record<string, unknown> | null) ?? {};
  const key = job.uploadKey!;

  // Cleared by an unexpected error (see the doc comment), and by losing the
  // claim: the run that has the job now may still need the file.
  let deleteStaged = true;
  const fail = async (message: string) => {
    if (!(await settle(job, { status: "failed", error: message }))) deleteStaged = false;
    console.error(`[upload] failed — ${message}`);
  };

  let buffer: Buffer;
  try {
    const object = await getObject(key);
    if (!object) {
      // Nothing to run and nothing to clean up: the bytes are already gone.
      await fail("The staged file is no longer in storage.");
      return;
    }
    // ObjectBody hands back a stream; the pipeline wants the bytes.
    buffer = Buffer.from(await new Response(object.stream).arrayBuffer());
  } catch (err) {
    await fail(`Couldn't read the staged file: ${(err as Error).message}`);
    return;
  }

  // A file the phone PUT straight to storage arrives as it was picked, video
  // included: there was no VM in the path to pull the audio out first, as the
  // multipart route does. Done here so the pipeline still only sees audio.
  if (/\.(mov|mp4|m4v)$/i.test(key)) {
    try {
      buffer = await extractAudioTrack(buffer);
      options.ext = ".m4a";
    } catch (err) {
      await fail(
        err instanceof AudioExtractionError
          ? err.message
          : `Couldn't read the audio out of the video: ${(err as Error).message}`,
      );
      if (deleteStaged) await deleteObject(key).catch(() => {});
      return;
    }
  }

  try {
    // Same rule as a queued link above: a surah chosen on the form was chosen
    // by a person, so only the ayah range is left to detection, and
    // needsReview already holds that back on its own when the score is low.
    const surahChosenOnTheForm = options.surahNumber != null;
    const result = await runUploadPipeline(
      buffer,
      { ...(options as unknown as UploadBody) },
      { holdForReview: !surahChosenOnTheForm },
    );

    if ("error" in result) {
      // 503 is "couldn't check", which says nothing about the audio: keep the
      // file so Retry works. It used to be deleted with every refusal, so the
      // row offered Retry and Retry answered "upload it again".
      if (result.status === 503) deleteStaged = false;
      await fail(result.error);
      return;
    }

    if (!(await settle(job, { status: "done", trackId: result.track.id, error: null }))) {
      deleteStaged = false;
    }
    console.log(`[upload] done — "${result.track.title}" (${result.track.id})`);
    await afterImport(job, result.tracks);
  } catch (err) {
    const expected = isExpected(err);
    deleteStaged = expected;
    await fail(expected ? err.message : `Upload failed: ${(err as Error).message ?? "unknown error"}`);
    if (!expected) console.error(err);
  } finally {
    if (deleteStaged) await deleteObject(key).catch((err) => {
      console.error(`[upload] could not delete staged file ${key}`, err);
    });
  }
}

async function main() {
  const mode = ONCE ? " (--once)" : DRAIN ? " (--drain)" : "";
  console.log(
    `[import-worker] starting${mode}` +
      (ONCE || DRAIN ? "" : `, polling every ${POLL_INTERVAL_MS / 1000}s`),
  );

  await sweepStaging();

  let ran = 0;
  for (;;) {
    const job = await claimNext();
    if (job) {
      await runJob(job);
      ran += 1;
      if (ONCE) {
        while (awaitingAlignment.length > 0) {
          const t = awaitingAlignment.shift()!;
          await alignImported(t.id, t.title);
        }
        break;
      }
      continue;
    }
    // Follow-along only once nothing is waiting to be imported, one track at
    // a time and the queue asked again after each: a link sent meanwhile
    // waits for at most one alignment, never for a whole backlog of them.
    if (awaitingAlignment.length > 0) {
      const t = awaitingAlignment.shift()!;
      await alignImported(t.id, t.title);
      continue;
    }
    // Both one-shot modes stop on an empty queue; they differ only in whether
    // they stop after the first job as well.
    if (ONCE || DRAIN) {
      console.log(
        ran === 0 ? "[import-worker] nothing queued" : `[import-worker] drained ${ran} job(s)`,
      );
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error("[import-worker] fatal", err);
  process.exit(1);
});
