import { ownerOnly } from "@/lib/owner-only";
import { NextResponse } from "next/server";
import { probeDuration } from "@/lib/audio-trim";
import {
  isUnchecked,
  shouldQueueWork,
  detectFromTranscript,
  transcribeWithTimestamps,
  type TranscriptSegment,
  verifyRecitation,
  withAudioFile,
} from "@/lib/detect-audio";
import {
  MIN_SECTION_CONFIDENCE,
  SECTION_FLOOR_SECONDS,
  findFatihahRecitations,
  findSections,
  groupContinuations,
  reattributeInterludes,
  type SurahGroup,
  type SurahSection,
} from "@/lib/detect-boundaries";
import { FULL_TRANSCRIPT_CONFIDENCE } from "@/lib/detect-chain";
import { surahName } from "@/lib/surahs";
import { ExtractError, extractAudioForDetection } from "@/lib/extract";
import { planSurahOnly } from "@/lib/surah-only";
import { loadBySurah } from "@/lib/quran-corpus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Downloading and transcribing a whole recitation is quick, but not instant.
export const maxDuration = 600;

/**
 * Identifies the passage from the audio *before* anything is published.
 *
 * The import route already runs detection, but on the way to writing a row —
 * far too late to put a range in front of the user while the Add form is still
 * open. This exists so the form can show what the recitation actually says and
 * let it be corrected, instead of the range first appearing on a track that
 * already exists.
 *
 * The whole recording is transcribed rather than the opening five minutes that
 * detect-chain settles for. That matters here: detectAyahRange reports the
 * longest contiguous run it can see, so on a five-minute window a complete
 * Surah Ta-Ha comes back as "ayah 20-26" — a range that would be written into
 * the title as fact. findSections reads the entire recitation and reports the
 * span from its lowest ayah to its highest, which is the only way to tell a
 * genuine excerpt from a full surah. It also already returns a blank range for
 * a surah recited end to end, which is exactly how a full recording should be
 * labelled.
 */
export type DetectResponse = {
  surahNumber: number | null;
  surahName: string | null;
  ayahStart: number | null;
  ayahEnd: number | null;
  confidence: number | null;
  /**
   * Whether the client may fill the form with this.
   *
   * The same bar the importer uses to auto-apply a surah. Below it the answer
   * still comes back — the dev log is worth having — but the form stays blank
   * rather than showing a guess as though it were read off the recitation.
   */
  confident: boolean;
  /**
   * Set when the recording covers more than one surah — or the same surah
   * twice with something in between that isn't a straight continuation.
   *
   * A single From/To pair can't describe that, so the From/To fields stay
   * blank and the client offers `sections` as a picker instead.
   */
  multipleSurahs: boolean;
  /**
   * Set when a range was read but thrown away as impossible.
   *
   * Distinguishes the two reasons a range comes back blank, which otherwise
   * look identical: "this is the whole surah" and "the reading was nonsense".
   * The form says different things about each.
   */
  rangeDropped: boolean;
  /**
   * Every piece the audio was confident about, in the order recited — one
   * entry per track a split would produce, not one per raw seam.
   *
   * Al-Fatihah is left out here (see `fatihahRanges` instead): it opens a
   * rakah rather than being a subject of the recording, and that's exactly as
   * true the fifth time as the first. A surah picked back up in a later rakah
   * is folded into the section that started it when the pickup is a genuine
   * continuation — `rakahs` says how many raw sections went into a piece, so
   * the form can say so.
   *
   * Empty when nothing cleared the bar.
   */
  sections: SurahPick[];
  /**
   * Every trusted Al-Fatihah occurrence, as the range to cut if asked.
   *
   * Kept apart from `sections` because Fatihah is never something to pick as
   * the subject of an entry, but every recurrence of it is still something to
   * offer excluding — a Taraweeh recording says it once per rakah, not once.
   */
  fatihahRanges: { startSeconds: number; endSeconds: number }[];
  /**
   * Trusted sections were cleared, but the corpus matcher wasn't confident
   * enough about this many more to name them. A split doesn't drop these —
   * see splitRecording — so the count is surfaced up front rather than let
   * them show up as a surprise afterward.
   */
  unsureCount: number;
  /**
   * Set when the recording isn't Qur'an recitation at all.
   *
   * The form disables submission on this rather than letting someone fill in a
   * surah and a reciter for something the upload route is going to refuse
   * anyway. Answered by the same call the upload route gates on, so the two
   * can't drift apart.
   */
  notRecitation?: boolean;
  /** Whisper is missing, so nothing could be read off the audio either way. */
  unavailable?: boolean;
  /**
   * Nothing was read *here* because this deployment queues its work, not
   * because anything failed — the import will still detect the range once the
   * worker reaches it.
   *
   * Distinct from `unavailable` because the two ask different things of the
   * person reading them: one leaves the range their job, the other says it's
   * being taken care of. Flattening them told someone to fill in by hand a
   * field the form was about to fill in for them.
   */
  deferred?: boolean;
  /**
   * What reducing this recording to just the surah would take out.
   *
   * Present only when there is something to take out — a straight recitation
   * with no prayer around it leaves it absent rather than sending empty ranges,
   * so the form can tell "nothing to do" from "not asked".
   *
   * The ranges travel to the import as `excludeRanges`, which is why they're
   * planned here: the offsets describe the untouched download, and re-deriving
   * them on the server at import time would mean transcribing the whole
   * recording a second time. Carries its surah so a recording covering two
   * doesn't have one surah's plan applied to the other.
   */
  surahOnly?: SurahOnlyOffer;
};

export type SurahOnlyOffer = {
  surahNumber: number;
  surahName: string;
  excludeRanges: { startSeconds: number; endSeconds: number }[];
  /** Seconds the cut removes, for the form to say so before it happens. */
  removedSeconds: number;
  /** Ayat a later rakah recited again, trimmed so the surah reads once. */
  repeated: { ayahStart: number; ayahEnd: number }[];
  /** Other surahs found and left alone — a reason to split, not to delete. */
  otherSurahs: string[];
};

/**
 * The surah-only plan for whichever surah holds the most of the recording.
 *
 * One plan rather than one per group: the tick reduces the recording to the
 * surah it's being filed under, and on a recording that genuinely covers two
 * the honest answer is to split it instead — which the form offers separately.
 */
function planForDominantSurah(
  segments: TranscriptSegment[],
  sections: SurahSection[],
  fatihahRanges: { startSeconds: number; endSeconds: number }[],
  groups: SurahGroup[],
  durationSeconds: number,
): SurahOnlyOffer | undefined {
  const secondsOf = (group: SurahGroup) =>
    group.sections.reduce(
      (total, s) => total + ((s.endSeconds ?? durationSeconds) - s.startSeconds),
      0,
    );

  const dominant = groups.reduce<SurahGroup | null>(
    (best, group) => (best === null || secondsOf(group) > secondsOf(best) ? group : best),
    null,
  );
  if (!dominant) return undefined;

  const plan = planSurahOnly({
    segments,
    sections,
    fatihahRanges,
    surahNumber: dominant.surahNumber,
    durationSeconds,
  });
  if (plan.excludeRanges.length === 0) return undefined;

  return {
    surahNumber: dominant.surahNumber,
    surahName: dominant.surahName,
    excludeRanges: plan.excludeRanges,
    removedSeconds: plan.excludeRanges.reduce(
      (total, r) => total + (r.endSeconds - r.startSeconds),
      0,
    ),
    repeated: plan.repeated,
    otherSurahs: plan.otherSurahs,
  };
}

/** One piece the audio was confident about — what a split turns into a track. */
export type SurahPick = {
  surahNumber: number;
  surahName: string;
  startSeconds: number;
  /** Null when the last underlying section runs to the end of the recording. */
  endSeconds: number | null;
  ayahStart: number | null;
  ayahEnd: number | null;
  confidence: number;
  /** How many raw sections were stitched into this piece. 1 means it wasn't
   *  combined with anything else. */
  rakahs: number;
};

const EMPTY: DetectResponse = {
  surahNumber: null,
  surahName: null,
  ayahStart: null,
  ayahEnd: null,
  confidence: null,
  confident: false,
  multipleSurahs: false,
  rangeDropped: false,
  sections: [],
  fatihahRanges: [],
  unsureCount: 0,
};

function logDetect(source: string, result: DetectResponse, note?: string): void {
  if (process.env.NODE_ENV === "production") return;

  const what = note
    ? note
    : result.surahNumber
      ? `${result.surahName} ` +
        (result.ayahStart === null
          ? "(whole surah)"
          : `${result.ayahStart}-${result.ayahEnd}`) +
        ` · confidence ${result.confidence} — ${
          result.confident
            ? "autofilled"
            : `below ${FULL_TRANSCRIPT_CONFIDENCE}, left blank`
        }`
      : "no match";
  console.log(`\n[detect] ${source}\n    ${what}\n`);
}

/**
 * Slowest credible recitation pace, in seconds per ayah.
 *
 * A guard on the *range*, not the surah, because the two are not equally
 * trustworthy and the confidence score only speaks to the surah. Measured: the
 * 27:43 Ta-Ha this was built against runs 12.3s per ayah across 135 ayat. The
 * failure it catches is an order of magnitude off that — a 116-second stretch
 * of As-Saffat came back as "ayah 1-163", which is 0.7s per ayah and cannot be
 * a recitation of anything. It scored 0.866, so confidence would have waved it
 * straight through into the title.
 *
 * Raised from 2 to 4 after 2 let a real failure through. On the As-Saffat
 * recording the merged reading is "ayah 1-163" over 382 seconds — 2.34s per
 * ayah, which cleared a threshold of 2 and would have been autofilled as fact.
 * Observed band: verified recitation sits at 12.3s per ayah, every false
 * reading seen so far at 2.3, so 4 sits in the gap with margin either side
 * rather than splitting the difference.
 *
 * It only ever runs on a partial range. A surah recited end to end reports a
 * blank range long before this, so short surahs — where the pace is genuinely
 * quickest — are not the ones being judged here.
 */
const MIN_SECONDS_PER_AYAH = 4;

/** Whether a range could physically have been recited in the time available. */
function rangeIsPlausible(
  section: SurahSection,
  recordingSeconds: number,
): boolean {
  if (section.ayahStart === null || section.ayahEnd === null) return true;

  const ayat = section.ayahEnd - section.ayahStart + 1;
  if (ayat <= 0) return false;

  const span =
    (section.endSeconds ?? recordingSeconds) - section.startSeconds;
  if (span <= 0) return false;

  return span / ayat >= MIN_SECONDS_PER_AYAH;
}

function toPick(group: SurahGroup): SurahPick {
  return {
    surahNumber: group.surahNumber,
    surahName: group.surahName,
    startSeconds: group.sections[0].startSeconds,
    endSeconds: group.sections[group.sections.length - 1].endSeconds,
    ayahStart: group.ayahStart,
    ayahEnd: group.ayahEnd,
    confidence: group.confidence,
    rakahs: group.sections.length,
  };
}

function toResponse(
  group: SurahGroup,
  recordingSeconds: number,
  picks: SurahPick[],
  fatihahRanges: { startSeconds: number; endSeconds: number }[],
  unsureCount: number,
): DetectResponse {
  const merged: SurahSection = {
    surahNumber: group.surahNumber,
    surahName: group.surahName,
    startSeconds: group.sections[0].startSeconds,
    endSeconds: group.sections[group.sections.length - 1].endSeconds,
    ayahStart: group.ayahStart,
    ayahEnd: group.ayahEnd,
    confidence: group.confidence,
  };

  // An implausible range is dropped while the surah is kept. `confident`
  // deliberately does not fold in plausibility: it speaks for the surah, which
  // is the only thing the confidence score measures, so a bad range costs the
  // range and nothing else. Folding it in here made a rejected range suppress
  // the surah too, which is not what the field means.
  const plausible = rangeIsPlausible(merged, recordingSeconds);
  const hadRange = merged.ayahStart !== null || merged.ayahEnd !== null;

  return {
    surahNumber: merged.surahNumber,
    surahName: merged.surahName,
    ayahStart: plausible ? merged.ayahStart : null,
    ayahEnd: plausible ? merged.ayahEnd : null,
    confidence: merged.confidence,
    // findSections reads the whole recording, so this score is a
    // full-transcript one and belongs against that bar, not the capped one.
    confident: merged.confidence >= FULL_TRANSCRIPT_CONFIDENCE,
    multipleSurahs: false,
    rangeDropped: hadRange && !plausible,
    sections: picks,
    fatihahRanges,
    unsureCount,
  };
}

export async function POST(req: Request) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  // This route is a live preview — it exists to autofill the ayah-range
  // fields while someone is still looking at the form, so there is no queued
  // equivalent to fall back to the way import/upload do. Where the pipeline
  // is meant to queue (a slow shared vCPU), running whisper here anyway would
  // hold that request open for the same minutes PIPELINE_MODE=queue exists to
  // avoid — just for a phone waiting on a form field instead of a submit.
  // Leaving the fields blank costs nothing except a tap most people never
  // needed anyway; holding the connection open costs the exact frustration
  // the queue was built to prevent.
  if (await shouldQueueWork()) {
    return NextResponse.json({ ...EMPTY, deferred: true });
  }

  const contentType = req.headers.get("content-type") ?? "";

  let audio: Buffer;
  let source: string;

  try {
    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File) || file.size === 0) {
        return NextResponse.json({ error: "Expected an audio file" }, { status: 400 });
      }
      audio = Buffer.from(await file.arrayBuffer());
      source = `upload: ${file.name}`;
    } else {
      const body = (await req.json().catch(() => null)) as { url?: unknown } | null;
      const url = typeof body?.url === "string" ? body.url.trim() : "";
      if (!url) {
        return NextResponse.json({ error: "A link is required" }, { status: 400 });
      }
      audio = await extractAudioForDetection(url);
      source = url;
    }
  } catch (err) {
    if (err instanceof ExtractError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("detect: could not read the audio", err);
    return NextResponse.json(EMPTY);
  }

  try {
    const result = await withAudioFile(audio, async (audioPath) => {
      const durationSeconds = await probeDuration(audioPath).catch(() => 0);

      // Asked first, and asked with the identical call the upload and import
      // routes gate on — not a second opinion assembled from the transcript
      // below. The two must never disagree: a form that greys out Add for a
      // recording the server would have taken is as much a bug as the reverse,
      // and they transcribe with different models (see WHISPER_VERIFY_MODEL).
      //
      // The section matchers can't answer this. They answer "which surah is
      // this most like", which has an answer for any audio at all — a MrBeast
      // video came back as Surah Yusuf. Running this before them also means a
      // podcast costs one three-minute sample instead of a full transcription.
      const recitation = await verifyRecitation(audioPath, durationSeconds);
      if (isUnchecked(recitation)) {
        return {
          response: { ...EMPTY, unavailable: true },
          note: `couldn't check — ${recitation.message}`,
        };
      }
      if (!recitation.ok) {
        return {
          response: { ...EMPTY, notRecitation: true },
          note: `not recitation — ${recitation.coverage.toFixed(3)} of ${
            recitation.pairs
          } word pairs are Qur'anic (${recitation.reason})`,
        };
      }

      const segments = await transcribeWithTimestamps(audioPath);
      if (!segments) return { response: EMPTY, note: "couldn't transcribe" };

      let sections = findSections(segments, {
        minSectionSeconds: SECTION_FLOOR_SECONDS,
      });

      // A clip too short to have sections is one section. `findSections`
      // needs a run of windows to agree, so a clip of one or two lines — every
      // TikTok, most reels — comes back empty, and until Nov 2026 the form
      // then said nothing was found for a clip the import went on to label at
      // 1.000. Same gap, and the same answer, as `needsReview`.
      if (sections.length === 0) {
        const whole = detectFromTranscript(segments);
        if (whole) {
          sections = [
            {
              surahNumber: whole.surahNumber,
              surahName: surahName(whole.surahNumber) ?? "",
              startSeconds: 0,
              endSeconds: null,
              ayahStart: whole.ayahStart,
              ayahEnd: whole.ayahEnd,
              confidence: whole.confidence,
            },
          ];
        }
      }

      if (sections.length === 0) {
        return { response: EMPTY, note: "matched nothing in the corpus" };
      }

      // A section too unsure to cut on is too unsure to *count* as a surah.
      // Without this, a false seam sinks the whole answer: a 7-minute As-Saffat
      // was reported as multi-surah on the strength of a 113-second Al-Mu'minun
      // scoring 0.500, sitting between two real As-Saffat sections.
      const trusted = sections.filter(
        (s) => s.confidence >= MIN_SECTION_CONFIDENCE,
      );
      if (trusted.length === 0) {
        return {
          response: EMPTY,
          note: `nothing above ${MIN_SECTION_CONFIDENCE} (best ${Math.max(
            ...sections.map((s) => s.confidence),
          )})`,
        };
      }

      // Offered separately from the picker below: every Fatihah recitation is
      // something to cut, regardless of how many times it recurs or which
      // piece ends up chosen. Read off the transcript rather than off
      // `trusted` — a Fatihah is short enough to fall through section
      // segmentation, which surfaced three of six on one real recording, and
      // long enough that a mislabelled section runs into the surah behind it.
      // See findFatihahRecitations.
      const fatihahRanges = findFatihahRecitations(segments);

      // Not dropped by a split (see splitRecording), so surfaced here rather
      // than let it come as a surprise once one runs.
      const unsureCount = sections.length - trusted.length;

      // Drops Fatihah (unless it's all there is) and stitches a surah back
      // together across a rakah boundary only when the pickup genuinely
      // continues where the last one left off.
      const recordingSeconds = segments[segments.length - 1].endSeconds;

      // Sections named as other surahs but sitting inside this reading are
      // re-read as it first, or the fragments never group: a continuous
      // Al-Baqarah 1-53 came back as "1-14, 17-24, Sad, Al-Hijr, 41-53" and was
      // labelled 41-53. See reattributeInterludes for the measurements.
      const placed = reattributeInterludes(segments, trusted, recordingSeconds);
      const groups = groupContinuations(placed);
      const picks = groups.map(toPick);

      // What the "keep only the surah" tick would take out, planned here where
      // the transcript is: the form knows nothing about where inside a rakah's
      // portion the recitation picks up from the last one, and finding out
      // means the timestamps. Computed for the surah holding the most audio —
      // on a recording covering two, the tick is only offered once the form's
      // chosen surah matches this one.
      const surahOnly = planForDominantSurah(
        segments,
        placed,
        fatihahRanges,
        groups,
        recordingSeconds,
      );

      if (groups.length > 1) {
        return {
          response: {
            ...EMPTY,
            multipleSurahs: true,
            sections: picks,
            fatihahRanges,
            unsureCount,
            surahOnly,
          },
          note: `${groups.length} pieces (${picks
            .map((p) => p.surahName)
            .join(", ")}) — offering a picker`,
        };
      }

      // One logical piece — possibly several rakahs of the same surah,
      // stitched together above. Widening onto the whole surah is written as
      // a blank range rather than "1 to the last ayah", same as everywhere
      // else in the app; `groupContinuations` doesn't know the surah's total
      // ayah count, so that rule is re-applied here on the stitched result.
      const only = groups[0];
      let ayahStart = only.ayahStart;
      let ayahEnd = only.ayahEnd;
      const total = loadBySurah().get(only.surahNumber)?.length ?? 0;
      if (ayahStart === 1 && total > 0 && ayahEnd !== null && ayahEnd >= total - 1) {
        ayahStart = null;
        ayahEnd = null;
      }

      const response = {
        ...toResponse(
          { ...only, ayahStart, ayahEnd },
          recordingSeconds,
          picks,
          fatihahRanges,
          unsureCount,
        ),
        surahOnly,
      };
      return {
        response,
        note:
          only.ayahStart !== null && response.ayahStart === null
            ? `range ${only.ayahStart}-${only.ayahEnd} was impossible in the time available — surah kept, range dropped`
            : undefined,
      };
    });

    logDetect(source, result.response, result.note);
    return NextResponse.json(result.response);
  } catch (err) {
    console.error("detect failed", err);
    return NextResponse.json(EMPTY);
  }
}
