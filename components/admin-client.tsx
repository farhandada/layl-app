"use client";

import { useRouter } from "next/navigation";
import { useToast } from "@/components/toast-provider";
import Link from "next/link";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, ClipboardPaste, Link2, Loader2, Upload, X } from "lucide-react";
import { FATIHAH_SURAH_NUMBER, SURAH_NAMES, ayahRangeProblem } from "@/lib/surahs";
import { extractReciter } from "@/lib/extract-reciter";
import { addressOf } from "@/lib/honorifics";
import { parseTitle } from "@/lib/parse-title";
import { formatDuration, MAX_UPLOAD_SECONDS, tooLongMessage } from "@/lib/upload-limits";
import { AyahField, Field, SurahField } from "@/components/metadata-fields";
import { formatTime, trackDisplayTitle, type PlayerTrack, type ReciterSummary } from "@/lib/types";

/** The fields of a stored track the success message reads. */
type PlayerTrackLabel = {
  title: string;
  ayahStart: number | null;
  ayahEnd: number | null;
  needsReview: boolean;
};

type Mode = "link" | "file";

type SurahCandidate = {
  number: number;
  name: string;
  ayahStart: number | null;
  ayahEnd: number | null;
};

type Detected = {
  surahNumber: number | null;
  surahName: string | null;
  ayahStart: number | null;
  ayahEnd: number | null;
  reciterName: string | null;
  reciterId: string | null;
  reciterSource: ReciterSource | null;
  /** The title the source addressed the reciter by, canonically spelled. */
  reciterHonorific: string | null;
  /** What that reciter's profile says today, when they already exist. */
  reciterCurrentHonorific: string | null;
  /**
   * True when the guess has to be approved rather than applied. Set for any
   * name that would create a new reciter, and for anything read out of a
   * description. See lib/extract-reciter.ts.
   */
  reciterNeedsConfirmation: boolean;
  /** Every surah named. More than one means the upload spans several. */
  candidates: SurahCandidate[];
};

type ReciterSource = "title" | "channel" | "description";

/** A detected reciter awaiting a yes/no, as opposed to one already applied. */
type ReciterSuggestion = {
  name: string;
  /** Set when the name resolved to someone already in the library. */
  existingId: string | null;
  /** The title the source used, shown so the yes/no covers it too. */
  honorific: string | null;
  source: ReciterSource | null;
};

type ProbeResult = {
  title: string;
  durationSeconds: number;
  thumbnailUrl: string | null;
  uploader: string | null;
  sourceUrl: string;
  existing: { id: string; title: string } | null;
  /** What the server read out of the title and caption. All stays editable. */
  detected: Detected | null;
  /** The surah name when one was identified, otherwise null. */
  suggestedTitle: string | null;
};

/**
 * A link this server was refused, and everything it could still find out about
 * it without downloading anything.
 *
 * The download is what YouTube blocks by address; the metadata is readable
 * either way, so the queue form is the same form as the import one rather than
 * a bare URL and a reciter picker. Every field here may be null — the queue
 * accepts a link it knows nothing about, and the worker fills in what it can
 * from its own probe.
 */
type QueueOffer = {
  url: string;
  preview: {
    title: string;
    channel: string | null;
    thumbnailUrl: string | null;
    durationSeconds: number | null;
  } | null;
  detected: Detected | null;
  suggestedTitle: string | null;
  existing: { id: string; title: string } | null;
};

const NEW_RECITER = "__new__";

export default function AdminClient({
  reciters,
  initialReciterId = "",
  initialUrl = "",
  queueMode = false,
}: {
  reciters: ReciterSummary[];
  /**
   * Whether this server queues uploads for the worker rather than running
   * them inline (`shouldQueueWork`). Decides what the upload form asks for:
   * on a queueing server nothing the form could detect comes back before the
   * file is sent, so the controls that act on a detection are noise there.
   */
  queueMode?: boolean;
  /**
   * The reciter this form was opened for, from the button on their page.
   * Empty for the plain /admin form.
   *
   * It is a stated pick rather than a guess, so it outranks anything read off
   * a title, a channel or a filename — those get offered instead of applied
   * (see applyDetected). Everything else about the form is unchanged: the
   * picker still lists everyone, and changing it is one tap.
   */
  initialReciterId?: string;
  /**
   * A link to open the form on, from `/admin?url=…`.
   *
   * What makes "share to Layl" possible from the phone: an iOS Shortcut in
   * the share sheet opens that address with the video's link in it, and the
   * form arrives already fetching — no copying the link, switching apps and
   * pasting. Nothing is imported by arriving here; it is the same Fetch the
   * button does, and the Add button still has to be pressed.
   */
  initialUrl?: string;
}) {
  const [mode, setMode] = useState<Mode>("link");
  // Bumped to make the queue list refetch once something lands in it. Lives
  // here rather than in either form so one list covers both: it used to be
  // drawn on the link tab only, so a queued upload was never seen again.
  const [queueVersion, setQueueVersion] = useState(0);
  const onQueued = useCallback(() => setQueueVersion((v) => v + 1), []);

  return (
    <>
      <div className="mb-6 flex gap-1 rounded-xl bg-surface p-1">
        <TabButton active={mode === "link"} onClick={() => setMode("link")}>
          <Link2 size={16} />
          From a link
        </TabButton>
        <TabButton active={mode === "file"} onClick={() => setMode("file")}>
          <Upload size={16} />
          Upload a file
        </TabButton>
      </div>

      {/* Both stay mounted and the other is hidden. Swapping them unmounted
          the one left behind, so switching tabs mid-upload showed a blank form
          while the upload carried on unseen — its failure shown nowhere, and
          picking the file again made a second job. */}
      <div hidden={mode !== "link"}>
        <LinkImport
          reciters={reciters}
          initialReciterId={initialReciterId}
          initialUrl={initialUrl}
          onQueued={onQueued}
        />
      </div>
      <div hidden={mode !== "file"}>
        <FileUpload
          reciters={reciters}
          initialReciterId={initialReciterId}
          queueMode={queueMode}
          onQueued={onQueued}
        />
      </div>

      <div className="mt-6">
        <ImportQueue version={queueVersion} />
      </div>
    </>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      // 48px tall: these were 36, the only controls on the screen under it.
      className={`flex min-h-12 flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition ${
        active ? "bg-surface-2 text-text" : "text-muted hover:text-text"
      }`}
    >
      {children}
    </button>
  );
}

// ------------------------------------------------------------ ayah detection

/**
 * One piece of the recording the audio was confident about — what a split
 * would turn into a track. Al-Fatihah never appears here; see
 * `fatihahRanges` on `DetectResponse` instead.
 */
export type DetectedSection = {
  surahNumber: number;
  surahName: string;
  /** Where the first underlying rakah starts. */
  startSeconds: number;
  /** Null when the last underlying rakah runs to the end of the recording. */
  endSeconds: number | null;
  ayahStart: number | null;
  ayahEnd: number | null;
  confidence: number;
  /** How many rakahs were stitched into this piece. 1 means it wasn't
   *  combined with anything else. */
  rakahs: number;
};

type DetectResponse = {
  surahNumber: number | null;
  surahName: string | null;
  ayahStart: number | null;
  ayahEnd: number | null;
  confidence: number | null;
  confident: boolean;
  multipleSurahs: boolean;
  rangeDropped: boolean;
  sections: DetectedSection[];
  /** Every trusted Al-Fatihah occurrence, as the range to cut if asked — a
   *  Taraweeh recording says it once per rakah, not once. */
  fatihahRanges: { startSeconds: number; endSeconds: number }[];
  /** Stretches the corpus matcher wasn't confident enough to name. A split
   *  keeps these as their own unlabelled, needs-review pieces rather than
   *  dropping them, so it's worth saying up front that they exist. */
  unsureCount: number;
  /** The recording isn't Qur'an recitation. Adding it is refused server-side,
   *  so the form says so and disables the button rather than letting someone
   *  fill in a surah for something that will be turned away. */
  notRecitation?: boolean;
  /** Whisper couldn't be run at all, so nothing was read off the audio either
   *  way. The server has always sent this; the form used to drop it on the
   *  floor and show the same two blank boxes as a successful whole-surah
   *  reading. */
  unavailable?: boolean;
  deferred?: boolean;
  /** What reducing the recording to just the surah would take out. Absent when
   *  there is nothing to take out, which is how "nothing to do" is told apart
   *  from "the audio was never asked". See SurahOnlyOffer on the route. */
  surahOnly?: {
    surahNumber: number;
    surahName: string;
    excludeRanges: { startSeconds: number; endSeconds: number }[];
    removedSeconds: number;
    repeated: { ayahStart: number; ayahEnd: number }[];
    otherSurahs: string[];
  };
  /** Set on a non-200 — the reason the audio couldn't be fetched. */
  error?: string;
};

/**
 * Fills the ayah range in from the recitation itself, in the background.
 *
 * Runs only when the range is still unknown, and never blocks the form: a
 * 27-minute recording takes over a minute to transcribe, so the alternative to
 * letting this arrive late is not having it at all. Submitting before it lands
 * costs nothing but the preview — the import runs the same detection server
 * side and fills the range in itself (see runDetectionChain), so this races
 * the user for the chance to *show* the range, not for the range to exist.
 *
 * Nothing is written over the top of the user. A range typed by hand wins, a
 * superseded request is dropped rather than applied to whatever link is on
 * screen by then, and a reading that disagrees with the chosen surah is
 * reported rather than used — filling ayah numbers from one surah into another
 * is exactly the kind of confident wrong label this app refuses to produce.
 */
function useAyahDetection(form: {
  surahNumber: string;
  /** What's in the boxes now — parsed off the title, unless typed over. */
  ayahStart: string;
  ayahEnd: string;
  ayahTouched: boolean;
  setSurahNumber: (v: string) => void;
  setAyahStart: (v: string) => void;
  setAyahEnd: (v: string) => void;
}) {
  const [running, setRunning] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // The pieces the audio found, kept so the form can offer them as a picker
  // and read a chosen one's range and timestamps back out.
  const [sections, setSections] = useState<DetectedSection[]>([]);
  // Every trusted Al-Fatihah occurrence, kept apart from `sections` since it's
  // never something to pick as the subject of an entry — only ever something
  // to offer excluding.
  const [fatihahRanges, setFatihahRanges] = useState<
    { startSeconds: number; endSeconds: number }[]
  >([]);
  const [multipleSurahs, setMultipleSurahs] = useState(false);
  const [unsureCount, setUnsureCount] = useState(0);
  const [surahOnly, setSurahOnly] = useState<DetectResponse["surahOnly"]>(undefined);
  // The one piece the audio found and the form didn't apply, kept so it can be
  // offered instead of dropped. See SectionPicker's single-section copy.
  const [suggestion, setSuggestion] = useState<DetectedSection | null>(null);
  // Not merged into `note`: this one stops the form rather than annotating it.
  const [notRecitation, setNotRecitation] = useState(false);

  // Read from async callbacks, where captured state would be whatever it was
  // when the request went out rather than what it is when the answer lands.
  const surahRef = useRef(form.surahNumber);
  const touchedRef = useRef(form.ayahTouched);
  const rangeRef = useRef({ start: form.ayahStart, end: form.ayahEnd });
  useEffect(() => {
    surahRef.current = form.surahNumber;
  }, [form.surahNumber]);
  useEffect(() => {
    touchedRef.current = form.ayahTouched;
  }, [form.ayahTouched]);
  useEffect(() => {
    rangeRef.current = { start: form.ayahStart, end: form.ayahEnd };
  }, [form.ayahStart, form.ayahEnd]);

  // Bumped by every new request, so an older one can tell it's been overtaken.
  const token = useRef(0);

  // What this hook last wrote into the form, so a new file or link can take
  // back exactly that and nothing typed by hand. Picking a second file used
  // to keep the first one's detected surah and range — and a range already
  // there skipped detection, so the second file went in under the first
  // one's label (Nov 2026).
  const wrote = useRef<{ surah?: string; start?: string; end?: string }>({});
  const { setSurahNumber: rawSurah, setAyahStart: rawStart, setAyahEnd: rawEnd } = form;
  const setSurahNumber = useCallback((v: string) => {
    wrote.current.surah = v;
    rawSurah(v);
  }, [rawSurah]);
  const setAyahStart = useCallback((v: string) => {
    wrote.current.start = v;
    rawStart(v);
  }, [rawStart]);
  const setAyahEnd = useCallback((v: string) => {
    wrote.current.end = v;
    rawEnd(v);
  }, [rawEnd]);
  /** Clears whatever detection filled in that's still as it left it. */
  const forget = useCallback(
    (now: { surah: string; start: string; end: string }) => {
      const w = wrote.current;
      const cleared = { surah: false, range: false };
      if (w.surah !== undefined && w.surah === now.surah) {
        rawSurah("");
        cleared.surah = true;
      }
      if ((w.start !== undefined || w.end !== undefined) && (w.start ?? "") === now.start && (w.end ?? "") === now.end) {
        rawStart("");
        rawEnd("");
        cleared.range = true;
      }
      wrote.current = {};
      return cleared;
    },
    [rawSurah, rawStart, rawEnd],
  );

  const cancel = useCallback(() => {
    token.current++;
    setRunning(false);
    setNote(null);
    setSections([]);
    setFatihahRanges([]);
    setMultipleSurahs(false);
    setUnsureCount(0);
    setSurahOnly(undefined);
    setSuggestion(null);
    setNotRecitation(false);
  }, []);

  const run = useCallback(
    async (payload: { url: string } | FormData) => {
      const mine = ++token.current;
      setRunning(true);
      setNote(null);
      setSections([]);
      setFatihahRanges([]);
      setMultipleSurahs(false);
      setUnsureCount(0);
      setSurahOnly(undefined);
      setSuggestion(null);
      setNotRecitation(false);

      try {
        const res = await fetch(
          "/api/admin/detect",
          payload instanceof FormData
            ? { method: "POST", body: payload }
            : {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
              },
        );
        const detected = (await res.json()) as DetectResponse;
        if (mine !== token.current) return;

        // Every way this can fail used to fail silently, which is the whole
        // reason "it never fills in the ayah numbers" was so hard to place:
        // blank fields look identical whether the server never managed to
        // fetch the audio, whisper isn't installed, or the recitation simply
        // covers a whole surah. Only the last of those is working as intended.
        //
        // It matters most where it can't be reproduced: the server downloads
        // the media itself, so a host whose address Instagram or YouTube will
        // serve metadata to but not media gets a probe that fills the title
        // and a detection that dies — permanently, and until now mutely.
        if (!res.ok) {
          setNote(
            detected.error
              ? `Couldn't listen to the recitation: ${detected.error}`
              : "Couldn't detect the ayah range.",
          );
          return;
        }

        // Checked before `unavailable`, and worded as a plan rather than a
        // failure: nothing went wrong, the work simply happens after the
        // import rather than while someone waits on the form. Saying
        // "fill it in by hand" here contradicted the option directly below it,
        // which promises to work the range out in the background.
        if (detected.deferred) {
          // Nothing to say: blank already means "worked out after adding".
          setNote(null);
          return;
        }

        if (detected.unavailable) {
          setNote(
            "Couldn't detect the ayah range.",
          );
          return;
        }

        // Nothing else on the response means anything once this is set — the
        // server sends no sections, no surah and no range with it.
        if (detected.notRecitation) {
          setNotRecitation(true);
          // No note as well: both forms put up their own red refusal for
          // this, and the two together said the same thing twice.
          setNote(null);
          return;
        }

        // Kept whatever the verdict: a trusted Al-Fatihah occurrence comes
        // back even on a single-surah recording, and the exclude option is
        // built from it.
        const found = detected.sections ?? [];
        setSections(found);
        setFatihahRanges(detected.fatihahRanges ?? []);
        setMultipleSurahs(detected.multipleSurahs);
        setUnsureCount(detected.unsureCount ?? 0);
        setSurahOnly(detected.surahOnly);

        if (detected.multipleSurahs) {
          // Only promise a picker when there is one. Sections are what it
          // renders from, so with none there is nothing below to point at.
          setNote(
            found.length > 0
              ? "More than one surah — pick one below."
              : "Sounds like more than one surah.",
          );
          return;
        }

        // A caption that names one ayah is saying where the recitation starts,
        // not where it stops. "Surah Al-Hashr (59:21)" on a 1:48 TikTok parses
        // to ayah 21–21 and the reading runs to 24 — the poster wrote the
        // opening reference, which is the normal way to caption a clip.
        //
        // So when the audio agrees about the surah and reads a span beginning
        // where the title said, its end is taken. Deliberately outside the
        // auto-apply bar below: that bar exists to stop an unsure *surah* being
        // written into a label, and here both sources already name the same
        // surah, so the only question left is where the recitation ends — which
        // is read off the recitation. Same reasoning as AYAH_PRESENT_FRACTION
        // being looser than detect-ayah's bar.
        //
        // Never contracts and never moves the start: this can only ever say
        // "it carried on past there", which is the one thing the audio is a
        // better witness to than the caption.
        if (
          !touchedRef.current &&
          detected.surahNumber !== null &&
          String(detected.surahNumber) === surahRef.current &&
          detected.ayahStart !== null &&
          detected.ayahEnd !== null &&
          String(detected.ayahStart) === rangeRef.current.start &&
          detected.ayahEnd > Number(rangeRef.current.end || 0)
        ) {
          setAyahEnd(String(detected.ayahEnd));
          setNote(
            `Extended to ayah ${detected.ayahEnd} from the audio.`,
          );
          return;
        }

        if (!detected.confident || !detected.surahNumber) {
          // Below the bar that may write a surah into a label unasked — but a
          // single piece read off the recitation is still the best answer
          // anyone has, so it's offered rather than dropped.
          if (found.length === 1 && !touchedRef.current) setSuggestion(found[0]);
          return;
        }
        if (touchedRef.current) return;

        const chosen = surahRef.current;
        if (!chosen) {
          setSurahNumber(String(detected.surahNumber));
        } else if (Number(chosen) !== detected.surahNumber) {
          setNote(
            `Sounds like ${detected.surahName} — range left blank.`,
          );
          return;
        }

        setAyahStart(detected.ayahStart === null ? "" : String(detected.ayahStart));
        setAyahEnd(detected.ayahEnd === null ? "" : String(detected.ayahEnd));
        setNote(
          detected.rangeDropped
            ? "Couldn't detect the ayah range."
            : detected.ayahStart === null
              ? "Heard the whole surah, so no range is needed."
              : detected.ayahStart === detected.ayahEnd
                ? `Ayah ${detected.ayahStart}, from the audio.`
                : `Ayat ${detected.ayahStart}–${detected.ayahEnd}, from the audio.`,
        );
      } catch {
        // Reaching here means the request never came back at all — the phone
        // dropped the connection, or the tab was backgrounded long enough for
        // iOS to kill it, which a slow host makes likely rather than rare.
        // Still only a convenience, so the form stays usable; it just says so
        // now instead of leaving two empty boxes to explain themselves.
        if (mine === token.current) {
          setNote("Lost the connection before the ayah range came back.");
        }
      } finally {
        if (mine === token.current) setRunning(false);
      }
    },
    [setSurahNumber, setAyahStart, setAyahEnd],
  );

  /**
   * Applies one detected section to the form.
   *
   * The range comes from that section's own reading rather than the merged
   * answer, which is the point of the picker: on a recording covering two
   * surahs the merged range describes neither of them.
   */
  const choose = useCallback(
    (section: DetectedSection) => {
      setSurahNumber(String(section.surahNumber));
      setAyahStart(section.ayahStart === null ? "" : String(section.ayahStart));
      setAyahEnd(section.ayahEnd === null ? "" : String(section.ayahEnd));
      const combined =
        section.rakahs > 1 ? ` (combined from ${section.rakahs} rakahs)` : "";
      setNote(
        section.ayahStart === null
          ? `${section.surahName} — heard end to end, so no range is needed.${combined}`
          : `${section.surahName}, ayat ${section.ayahStart}–${section.ayahEnd}.${combined}`,
      );
    },
    [setSurahNumber, setAyahStart, setAyahEnd],
  );

  return {
    running,
    note,
    sections,
    fatihahRanges,
    multipleSurahs,
    unsureCount,
    surahOnly,
    suggestion,
    notRecitation,
    run,
    cancel,
    choose,
    forget,
  };
}

/**
 * Picker over the surahs the audio actually found.
 *
 * Replaces a picker that rendered from the *title's* parsed candidates, which
 * could only ever appear when the title already named several surahs — the one
 * case where audio detection isn't what discovered them. When the title said
 * nothing, the old picker rendered nothing while the note still said "pick one
 * below", and on the upload tab there was no picker at all.
 */
function SectionPicker({
  sections,
  surahNumber,
  onChoose,
}: {
  sections: DetectedSection[];
  surahNumber: string;
  onChoose: (section: DetectedSection) => void;
}) {
  if (sections.length === 0) return null;

  return (
    <div className="rounded-xl bg-amber-500/10 p-3">
      {/* One piece is not a choice, it's a suggestion — it shows up here when
          the reading wasn't confident enough to fill the form on its own, which
          is the normal outcome for mujawwad. Offering it beats leaving the
          boxes blank with the answer already known, and it stays a tap rather
          than an autofill because the confidence bar is what it is. */}
      {sections.length === 1 ? (
        <>
          <p className="text-sm text-amber-300">
            Heard {sections[0].surahName}
            {sections[0].ayahStart === null
              ? " end to end"
              : `, ayah ${sections[0].ayahStart}–${sections[0].ayahEnd}`}
            {sections[0].rakahs > 1
              ? ` across ${sections[0].rakahs} rakahs`
              : ""}
            .
          </p>
          <p className="mt-1 text-xs text-muted">
            Not certain — tap to use it.
          </p>
        </>
      ) : (
        <>
          <p className="text-sm text-amber-300">
            Heard {sections.length} pieces in this recording.
          </p>
          <p className="mt-1 text-xs text-muted">
            Pick one, or tick Split above to keep them all.
          </p>
        </>
      )}
      <div className="mt-2.5 flex flex-wrap gap-2">
        {sections.map((section) => {
          const selected = surahNumber === String(section.surahNumber);
          return (
            <button
              // Start time rather than surah number: a recording can return to
              // the same surah, and React needs the two entries kept apart.
              key={`${section.surahNumber}-${section.startSeconds}`}
              type="button"
              onClick={() => onChoose(section)}
              className={`min-h-12 rounded-lg px-3 py-1.5 text-left text-sm transition ${
                selected ? "bg-accent text-black" : "bg-surface-2 hover:bg-surface-2/70"
              }`}
            >
              {section.surahNumber}. {section.surahName}
              <span className="ml-1.5 opacity-70">
                {section.ayahStart === null
                  ? "all"
                  : `${section.ayahStart}${
                      section.ayahEnd && section.ayahEnd !== section.ayahStart
                        ? `–${section.ayahEnd}`
                        : ""
                    }`}
              </span>
              {section.rakahs > 1 && (
                <span className="ml-1.5 opacity-70">
                  · {section.rakahs} rakahs combined
                </span>
              )}
              <span className="block text-xs opacity-60">
                from {formatTime(section.startSeconds)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * The Al-Fatihah ranges to offer cutting, or an empty array.
 *
 * Offered only once a different surah is settled on: with nothing chosen there
 * is no "the rest" to keep, and on a recording that really is Al-Fatihah the
 * option would propose deleting the whole thing. Every trusted occurrence is
 * offered together — a Taraweeh recording says it once per rakah, not once.
 */
function fatihahRangesToExclude(
  fatihahRanges: { startSeconds: number; endSeconds: number }[],
  surahNumber: string,
): { startSeconds: number; endSeconds: number }[] {
  if (!surahNumber || Number(surahNumber) === FATIHAH_SURAH_NUMBER) return [];
  return fatihahRanges;
}

/**
 * Picker over the surahs the *title* named, with the range each was given.
 *
 * The sibling of SectionPicker, for the one case that picker can't serve: a
 * queued link, where the audio is on the other side of the block and the
 * title's own list is the only evidence there is. Kept separate rather than
 * feeding candidates through SectionPicker, which wants offsets and a
 * confidence that a parsed title has no honest values for.
 *
 * Both endpoints of the range come with the tap. A title that says
 * "Al-Ma'idah (20–26)" has already answered the ayah question for that surah,
 * and making it a second, manual step is how a range that was known ends up
 * blank.
 */
function CandidatePicker({
  candidates,
  surahNumber,
  onChoose,
}: {
  candidates: SurahCandidate[];
  surahNumber: string;
  onChoose: (candidate: SurahCandidate) => void;
}) {
  if (candidates.length === 0) return null;

  return (
    <div className="rounded-xl bg-surface-2/50 p-3">
      <p className="text-xs text-muted">
        Pick one.
      </p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {candidates.map((candidate) => {
          const selected = surahNumber === String(candidate.number);
          return (
            <button
              key={candidate.number}
              type="button"
              onClick={() => onChoose(candidate)}
              className={`min-h-12 rounded-lg px-3 py-1.5 text-left text-sm transition ${
                selected ? "bg-accent text-black" : "bg-surface hover:bg-surface/70"
              }`}
            >
              {candidate.number}. {candidate.name}
              {candidate.ayahStart !== null && (
                <span className="block text-xs opacity-70">
                  Ayah {candidate.ayahStart}
                  {candidate.ayahEnd !== null && candidate.ayahEnd !== candidate.ayahStart
                    ? `–${candidate.ayahEnd}`
                    : ""}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Checkbox offering to cut every detected Fatihah occurrence out of the recording. */
/**
 * The tick that reduces a recorded prayer to the surah being filed.
 *
 * Shown only where the audio actually found a prayer to strip — a straight
 * recitation gets the silence-trim tick instead, because a control claiming to
 * remove rakahs from a recording with no rakahs in it is worse than none. It
 * says what it will take out, in pieces and in minutes, before it takes it:
 * this applies on submit rather than through the review sheet, so the sheet's
 * job of showing the damage first has to be done here.
 */
function KeepOnlySurah({
  checked,
  onChange,
  offer,
  ranges,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  offer: NonNullable<DetectResponse["surahOnly"]>;
  ranges: { startSeconds: number; endSeconds: number }[];
}) {
  const repeat = offer.repeated[0];

  return (
    <div className="rounded-lg bg-surface-2/50 p-3">
      <label className="flex cursor-pointer items-start gap-2.5">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
        />
        <span className="text-sm">
          Keep only the surah
          <span className="block text-xs text-muted">
            Takes out {ranges.length} stretch{ranges.length === 1 ? "" : "es"}{" "}
            that aren&apos;t {offer.surahName} —{" "}
            {formatTime(Math.round(offer.removedSeconds))} of takbir, Al-Fatihah
            and rukuh between the rakahs
            {repeat
              ? `, and picks ayah ${repeat.ayahEnd + 1} up where the last rakah stopped rather than repeating ${repeat.ayahStart}–${repeat.ayahEnd}`
              : ""}
            . Undoable in the editor afterwards.
          </span>
        </span>
      </label>

      {/* Deliberately not "another surah is in here, go and split it": on the
          recording this was measured against, both stretches named as other
          surahs were the filed surah all along — the Adam narrative in
          Al-Baqarah reads almost word for word like Sad and Al-Hijr. The label
          is a reason to keep the audio, not evidence about what it is. See
          lib/surah-only.ts. */}
      {offer.otherSurahs.length > 0 && (
        <p className="mt-2 pl-6 text-xs text-muted">
          Some of this was read as {offer.otherSurahs.join(" and ")} rather than{" "}
          {offer.surahName}, so it&apos;s being kept either way — passages that
          repeat across surahs are easy to mistake, and nothing that might be
          recitation gets cut.
        </p>
      )}
    </div>
  );
}

/**
 * Choosing the audio, sized for a thumb.
 *
 * The default file input renders as a small "Choose File" button with the
 * filename beside it — under the 48px this app holds itself to, and on iOS it
 * says nothing about where a voice memo actually lives. This is the whole box:
 * tap anywhere on it, or drop a file on it from a desktop.
 *
 * Recording *in* the app was considered and deliberately not built. The
 * recording worth having most is Taraweeh, and during it the phone is face
 * down and the screen is locked — which is exactly when iOS suspends a
 * backgrounded Safari tab, the same platform behaviour that stops this app
 * routing playback through Web Audio. A recorder that drops an hour into qiyam
 * would lose a night that cannot be recorded again. Voice Memos survives a
 * locked screen and a phone call; the job here is only to take its file.
 */
/**
 * How long an upload may go without a byte moving before it is given up on.
 *
 * Neither XHR here had a timeout, so a connection that stalled without
 * erroring — a lift, a tunnel, the phone handing off between towers — left
 * the button on "Uploading 43%" and the form busy until the page was
 * reloaded. A minute is long past any honest pause on a phone.
 */
const UPLOAD_STALL_MS = 60_000;

/**
 * Aborts `xhr` once no upload progress has been seen for UPLOAD_STALL_MS.
 * `moved` resets the clock; `stop` ends the watch for good, once the bytes
 * are all up and what remains is the server's own work.
 */
function watchForStall(xhr: XMLHttpRequest) {
  let timer: number | undefined;
  const arm = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      stalled = true;
      xhr.abort();
    }, UPLOAD_STALL_MS);
  };
  let stalled = false;
  arm();
  return {
    moved: arm,
    stop: () => window.clearTimeout(timer),
    get stalled() {
      return stalled;
    },
  };
}

/**
 * POSTs a form and reports how much of it has gone up.
 *
 * XMLHttpRequest rather than fetch, for the one thing fetch still cannot do:
 * upload progress. It matters here more than anywhere else in the app — a
 * Taraweeh recording off a phone is tens of megabytes, and on a phone
 * connection that is minutes during which a plain fetch shows a button that
 * looks frozen and invites a second tap.
 */
function postWithProgress(
  url: string,
  body: FormData,
  onProgress: (fraction: number) => void,
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    const watch = watchForStall(xhr);

    xhr.upload.onprogress = (e) => {
      watch.moved();
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    // The bytes are up; what's left is the server transcoding and checking,
    // which has no progress to report and is where the time actually goes —
    // so the stall watch ends here, or a long check would be cut off.
    xhr.upload.onload = () => {
      watch.stop();
      onProgress(1);
    };

    xhr.onload = () => {
      watch.stop();
      let data: Record<string, unknown> = {};
      try {
        data = JSON.parse(xhr.responseText) as Record<string, unknown>;
      } catch {
        // A non-JSON body means the request never reached the route — a proxy
        // rejecting the size, most likely. Handled by the caller as an error.
      }
      resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, data });
    };
    xhr.onerror = () => {
      watch.stop();
      reject(new Error("network"));
    };
    xhr.onabort = () => reject(new Error(watch.stalled ? "stalled" : "aborted"));
    xhr.send(body);
  });
}

/**
 * PUTs a file straight to a presigned storage URL, reporting progress.
 *
 * Resolves with whether storage took it. Rejects on a network-level failure —
 * which is also what a bucket with no CORS rule for this origin looks like
 * from here, and is the caller's cue to fall back to sending the file through
 * the server instead — and with "stalled" when the bytes stopped moving.
 */
function putWithProgress(
  url: string,
  file: File,
  contentType: string,
  onProgress: (fraction: number) => void,
): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", contentType);
    const watch = watchForStall(xhr);
    xhr.upload.onprogress = (e) => {
      watch.moved();
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      watch.stop();
      resolve(xhr.status >= 200 && xhr.status < 300);
    };
    xhr.onerror = () => {
      watch.stop();
      reject(new Error("network"));
    };
    xhr.onabort = () => reject(new Error(watch.stalled ? "stalled" : "aborted"));
    xhr.send(file);
  });
}

/** What the form shows for an upload that stopped moving. */
const STALLED_MESSAGE =
  "The upload stalled. Check your signal and try again.";

/**
 * Asks the server to queue a file already in storage, a few times over.
 *
 * Once the PUT has landed, the file must never be sent again: the queue step
 * is retried instead, and it is safe to retry because the server answers a
 * repeat for the same file with the job it already made. Until Nov 2026 a
 * dropped connection here fell through to the multipart route and sent the
 * whole recording a second time, through the VM, and could file it twice.
 */
async function queueStaged(
  body: Record<string, unknown>,
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  let lastError: unknown = null;
  for (const wait of [0, 2000, 5000, 10000]) {
    if (wait) await new Promise((r) => setTimeout(r, wait));
    try {
      const res = await fetch("/api/admin/upload/direct", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      // A server answer, good or bad, is final; only a lost one is retried —
      // a dropped response or the proxy's 502-504 while the app restarts. A
      // 507 (storage full) is an answer: retrying it deleted the file on the
      // first go and then said "the file didn't finish uploading".
      if (res.status < 502 || res.status > 504) return { ok: res.ok, status: res.status, data };
      lastError = data.error;
    } catch (err) {
      lastError = err;
    }
  }
  return {
    ok: false,
    status: 0,
    data: {
      error:
        "Uploaded, but couldn't add it to the queue. If it's not in the list below, try again." +
        (typeof lastError === "string" ? ` (${lastError})` : ""),
    },
  };
}

/**
 * Sends an upload the cheapest way the server allows, and says what happened.
 *
 * Phone → R2 directly where it can (see app/api/admin/upload/direct), so the
 * bytes never pass through the 1GB VM; the multipart route otherwise. The
 * fallback is taken when the direct PUT fails at the network level — a
 * missing CORS rule and a dropped connection look the same from a browser,
 * and the old route is known to work. Not when the PUT stalled (the network
 * is the problem, and a second attempt would stall the same way) and never
 * once the PUT has landed (see queueStaged).
 */
async function sendUpload(
  file: File,
  fields: Record<string, string>,
  onProgress: (fraction: number) => void,
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  let signed: Record<string, unknown> = {};
  try {
    const signRes = await fetch("/api/admin/upload/direct", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ step: "sign", name: file.name, size: file.size }),
    });
    signed = (await signRes.json().catch(() => ({}))) as Record<string, unknown>;
    if (!signRes.ok) return { ok: false, status: signRes.status, data: signed };
  } catch {
    // Signing failed outright; the multipart route below is the fallback.
    signed = {};
  }

  if (signed.direct) {
    let put = false;
    try {
      put = await putWithProgress(String(signed.url), file, String(signed.contentType), onProgress);
    } catch (err) {
      if ((err as Error).message === "stalled") {
        return { ok: false, status: 0, data: { error: STALLED_MESSAGE } };
      }
    }
    if (put) {
      onProgress(1);
      return queueStaged({ step: "queue", key: signed.key, name: file.name, options: fields });
    }
    onProgress(0);
  }

  const form = new FormData();
  form.set("file", file);
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  try {
    return await postWithProgress("/api/admin/upload", form, onProgress);
  } catch (err) {
    if ((err as Error).message === "stalled") {
      return { ok: false, status: 0, data: { error: STALLED_MESSAGE } };
    }
    throw err;
  }
}

function AudioFilePicker({
  file,
  seconds,
  accept,
  onPick,
}: {
  file: File | null;
  /** Read from the file once picked, so the length is shown before uploading. */
  seconds: number | null;
  accept: string;
  onPick: (file: File | null) => void;
}) {
  const [over, setOver] = useState(false);

  return (
    <label
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onPick(e.dataTransfer.files?.[0] ?? null);
      }}
      className={`flex min-h-24 w-full cursor-pointer items-center gap-3 rounded-xl border border-dashed px-4 py-4 transition ${
        over ? "border-accent bg-accent/10" : "border-border bg-surface"
      }`}
    >
      <input
        type="file"
        accept={accept}
        onChange={(e) => {
          onPick(e.target.files?.[0] ?? null);
          // Emptied once read: the file lives in state from here, and an
          // input still holding it fires no change when the same file is
          // chosen again — after an upload, or after taking it out.
          e.target.value = "";
        }}
        className="sr-only"
      />
      <Upload className="h-5 w-5 shrink-0 text-muted" aria-hidden />
      {file ? (
        <span className="min-w-0 text-sm">
          <span className="block truncate font-medium">{file.name}</span>
          <span className="block text-xs text-muted">
            {/* Clock time, not "2m": the rounded form is for limits like "over 3h"
                and called a 15-second clip "0m". */}
            {seconds === null ? "reading length…" : formatTime(seconds)} ·{" "}
            {(file.size / 1024 / 1024).toFixed(1)} MB · tap to choose a different
            one
          </span>
        </span>
      ) : (
        <span className="text-sm">
          Choose an audio or video file
          {/* The one tip that saves a dead end: Voice Memos aren't in Files
              until they're saved there. */}
          <span className="block text-xs text-muted">
            From Voice Memos: Share, then Save to Files.
          </span>
        </span>
      )}
    </label>
  );
}

function ExcludeFatihah({
  ranges,
  checked,
  onChange,
}: {
  ranges: { startSeconds: number; endSeconds: number }[];
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  const heard = ranges
    .map((r) => `${formatTime(r.startSeconds)}–${formatTime(r.endSeconds)}`)
    .join(", ");

  return (
    <label className="flex cursor-pointer items-start gap-2.5 rounded-lg bg-surface-2/50 p-3">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
      />
      <span className="text-sm">
        {ranges.length > 1
          ? `Exclude ${ranges.length} Al-Fatihah openings`
          : "Exclude Surah Al-Fatihah opening"}
        <span className="block text-xs text-muted">
          {ranges.length > 1
            ? "Every one in the recording"
            : "Keeps just the surah"}{" "}
          · {heard}
        </span>
      </span>
    </label>
  );
}

/**
 * Roughly how long transcribing a recording will take, as display text.
 *
 * Deliberately vague, and phrased that way in the UI. Whisper's throughput is
 * a property of the machine running it, and this app's two run at wildly
 * different speeds — a laptop transcribes far faster than real time, while the
 * free shared vCPU the deploy runs on has been measured doing ordinary work
 * 20-50x slower than the same task locally. A single honest number can't cover
 * both, so this errs toward the slow one: a figure someone waits *less* than is
 * a pleasant surprise, one they wait longer than is a broken promise.
 *
 * Tune SECONDS_PER_SECOND once there's a real measurement from the deployed
 * box rather than an inference from build times.
 */
const SECONDS_PER_SECOND = 1;

function analysisEstimate(durationSeconds: number): string {
  if (!durationSeconds) return "a few minutes";
  const minutes = Math.ceil((durationSeconds * SECONDS_PER_SECOND) / 60);
  if (minutes <= 1) return "about a minute";
  if (minutes < 10) return `about ${minutes} minutes`;
  // Past ten minutes the estimate is doing more harm than good as a precise
  // figure — round it hard rather than implying it's known to the minute.
  return `${Math.round(minutes / 5) * 5}+ minutes`;
}

/** The "listening…" line under the ayah fields. */
function DetectionHint({
  running,
  note,
}: {
  running: boolean;
  note: string | null;
}) {
  if (!running && !note) return null;

  return (
    <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted">
      {running && <Loader2 size={12} className="animate-spin" />}
      {running ? "Listening to the recitation for an ayah range…" : note}
    </p>
  );
}

// --------------------------------------------------------------- link import

/**
 * Presses Fetch once, when the form was opened on a link (`/admin?url=…`).
 *
 * A component of its own so the effect can be empty-keyed without capturing a
 * stale `onProbe`: it runs once, on the first commit, when the only state
 * that fetch reads — the link — is the one it was opened with. Deferred a
 * tick because the fetch sets state as it starts, which an effect body may
 * not do directly, and guarded because development mounts twice.
 */
function FetchOnArrival({ enabled, fetch }: { enabled: boolean; fetch: () => void }) {
  const done = useRef(false);
  useEffect(() => {
    if (!enabled || done.current) return;
    done.current = true;
    void Promise.resolve().then(fetch);
    // Once, by design — see above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

type AlreadyHave = {
  id: string;
  title: string;
  ayahStart: number | null;
  ayahEnd: number | null;
  durationSeconds: number;
};

/**
 * What the library already has of this passage from this reciter, asked once
 * the form knows both and only ever mentioned. Shared by the link and upload
 * forms: until Nov 2026 only the link form asked, so the same Al-Isra 9-12
 * uploaded as a screen recording went in beside the reel of it unremarked.
 */
function useAlreadyHave(
  reciterId: string,
  surahNumber: string | number | null | undefined,
  ayahStart: string | number | null | undefined,
  ayahEnd: string | number | null | undefined,
): AlreadyHave[] {
  const [found, setFound] = useState<{ key: string; tracks: AlreadyHave[] } | null>(null);
  const key =
    reciterId && surahNumber
      ? `reciterId=${encodeURIComponent(reciterId)}&surah=${surahNumber}` +
        (ayahStart ? `&from=${ayahStart}` : "") +
        (ayahEnd ? `&to=${ayahEnd}` : "")
      : null;
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    fetch(`/api/admin/duplicates?${key}`)
      .then((res) => (res.ok ? res.json() : { tracks: [] }))
      .catch(() => ({ tracks: [] }))
      .then((data) => {
        if (!cancelled) setFound({ key, tracks: data.tracks ?? [] });
      });
    return () => {
      cancelled = true;
    };
  }, [key]);
  // Derived rather than cleared in the effect: an answer for another passage
  // simply doesn't apply.
  return key && found?.key === key ? found.tracks : [];
}

function AlreadyHaveNotice({ tracks }: { tracks: AlreadyHave[] }) {
  if (tracks.length === 0) return null;
  return (
    <p role="status" className="rounded-xl bg-amber-400/10 px-4 py-3 text-sm text-amber-400">
      Already in your library from this reciter:{" "}
      {tracks.map((t) => `${trackDisplayTitle(t)} (${formatTime(t.durationSeconds)})`).join(", ")}
      . Adding this keeps both.
    </p>
  );
}

function LinkImport({
  reciters,
  initialReciterId,
  initialUrl,
  onQueued,
}: {
  reciters: ReciterSummary[];
  initialReciterId: string;
  initialUrl: string;
  onQueued: () => void;
}) {
  const router = useRouter();
  const [url, setUrl] = useState(initialUrl);
  const [probing, setProbing] = useState(false);
  const [probed, setProbed] = useState<ProbeResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [addedTrack, setAddedTrack] = useState<AddedTrack | null>(null);

  const [title, setTitle] = useState("");
  const [reciterId, setReciterId] = useState(initialReciterId);
  const [newReciter, setNewReciter] = useState("");
  // The title to create a *new* reciter with, once the detected name has been
  // accepted. Null when the name was typed by hand — the server reads a title
  // off the name itself in that case, so there is nothing to send.
  const [newReciterHonorific, setNewReciterHonorific] = useState<string | null>(
    null,
  );
  const [suggestion, setSuggestion] = useState<ReciterSuggestion | null>(null);
  // Whether the offer to retitle an *existing* reciter has been answered.
  // Nothing is written until it is: their profile may say what it says because
  // it was chosen there by hand.
  const [honorificChoice, setHonorificChoice] = useState<
    "pending" | "applied" | "dismissed"
  >("pending");
  const [surahNumber, setSurahNumber] = useState("");
  const [ayahStart, setAyahStart] = useState("");
  const [ayahEnd, setAyahEnd] = useState("");
  const [trimSilence, setTrimSilence] = useState(true);
  // Whether the server transcribes the recording at all. On by default because
  // a range nobody typed in has nothing else to answer it; off is the one
  // control that meaningfully changes how long an import takes, since it's the
  // only step whose cost scales with the length of the recitation.
  const [analyzeAudio, setAnalyzeAudio] = useState(true);
  // Separate from trimSilence deliberately. Skipping dead air is a sensible
  // default; taking minutes of takbir and Al-Fatihah out of a recorded prayer
  // is a decision, so it starts off and is ticked on purpose — the same shape
  // as the cleanup sheet, which shows what it will remove before removing it.
  const [keepOnlySurah, setKeepOnlySurah] = useState(false);
  const [excludeFatihah, setExcludeFatihah] = useState(false);
  const [splitOnImport, setSplitOnImport] = useState(false);
  // Whether a surah picked back up in a later rakah becomes one track or
  // stays as one per rakah. Only shown, and only sent, when splitting.
  const [combineContinuations, setCombineContinuations] = useState(true);
  const [importing, setImporting] = useState(false);
  // The link a bot check kept us from downloading, held so it can be labelled
  // and queued for the worker instead. Never set for any other failure:
  // everything else is a dead end that a different connection wouldn't fix.
  const [queueOffer, setQueueOffer] = useState<QueueOffer | null>(null);
  const [queueing, setQueueing] = useState(false);
  // Once the title is edited by hand, stop rewriting it underneath the user.
  const [titleTouched, setTitleTouched] = useState(false);
  // Same idea for the ayah range: a value typed here outranks anything the
  // background detection comes back with.
  const [ayahTouched, setAyahTouched] = useState(false);
  // Whether the surah was picked by hand, as opposed to filled in from the
  // caption or from listening. It decides who has the last word on the server:
  // a surah somebody chose is never overruled by the audio, one read off a
  // caption is checked against it (`surahSource` in lib/import-pipeline.ts).
  // Nothing sent this until Nov 2026, so every import arrived as "from the
  // title" — harmless while the title always won, and wrong the day it stopped.
  const [surahTouched, setSurahTouched] = useState(false);

  const detection = useAyahDetection({
    surahNumber,
    ayahStart,
    ayahEnd,
    ayahTouched,
    setSurahNumber,
    setAyahStart,
    setAyahEnd,
  });

  // What the server read out of the link — from a full probe, or from the
  // metadata it could still reach for one it wasn't allowed to download. The
  // same shape either way, so everything derived from it below reads the same.
  const detected = probed?.detected ?? queueOffer?.detected ?? null;

  const excludableFatihahRanges = fatihahRangesToExclude(
    detection.fatihahRanges,
    surahNumber,
  );
  // Only for the surah actually being filed: on a recording covering two, one
  // surah's plan applied to the other would cut the recitation and keep the
  // padding. Splitting turns it off for the same reason the Fatihah exclude is
  // turned off — splitRecording drops the padding itself, per piece.
  const surahOnlyRanges =
    !splitOnImport &&
    detection.surahOnly &&
    surahNumber &&
    Number(surahNumber) === detection.surahOnly.surahNumber
      ? detection.surahOnly.excludeRanges
      : [];
  /**
   * Why the submit button is greyed out, or null when it isn't.
   *
   * A disabled button with no explanation is a dead end: the reciter field sits
   * far enough up the form to be off-screen on a phone by the time you reach
   * the button, so "nothing happens when I tap it" is all there is to go on.
   * Named one at a time, in the order the fields appear, so following it is a
   * sequence rather than a checklist.
   *
   * The two conditions with their own visible explanation — an import already
   * running, and audio the gate refused — are deliberately not repeated here.
   */
  // What the library already has of this passage from this reciter — asked
  // once the form knows both, and only ever mentioned. See lib/duplicates.ts.
  const alreadyHave = useAlreadyHave(
    probed && reciterId !== NEW_RECITER ? reciterId : "",
    surahNumber,
    ayahStart,
    ayahEnd,
  );

  // A title is only demanded when nothing else will supply one: with
  // listening on, the recitation is named after the surah it is identified as.
  const blockedReason = !title.trim() && !analyzeAudio
    ? "Add a title, or turn listening back on so it names itself."
    : !reciterId
      ? "Pick a reciter first — the list is above."
      : reciterId === NEW_RECITER && !newReciter.trim()
        ? "Type the new reciter's name first."
        : ayahRangeProblem(
            surahNumber ? Number(surahNumber) : null,
            ayahStart ? Number(ayahStart) : null,
            ayahEnd ? Number(ayahEnd) : null,
          );
  // The title's own parse can name several surahs even when the audio hasn't
  // been asked yet; the audio can find more than the title ever could. Either
  // is reason enough to offer splitting.
  const namedSurahs = detected?.candidates?.length ?? 0;
  const offerSplit = namedSurahs > 1 || detection.multipleSurahs;
  // Several pieces are a choice; one piece is a suggestion the form wasn't
  // confident enough to apply itself. Both are offered the same way.
  const offeredSections = detection.multipleSurahs
    ? detection.sections
    : detection.suggestion
      ? [detection.suggestion]
      : [];
  const anyCombinedRakahs = detection.sections.some((s) => s.rakahs > 1);

  /**
   * The offer to retitle a reciter you already have, or null.
   *
   * Derived rather than kept in state so it re-answers itself as the picker
   * changes — and the last condition is the one that matters: the detected
   * title belongs to the detected *person*, so selecting somebody else takes
   * the offer away rather than transplanting it onto them.
   */
  const honorificOffer =
    detected?.reciterHonorific &&
    detected.reciterId &&
    detected.reciterCurrentHonorific &&
    detected.reciterHonorific !== detected.reciterCurrentHonorific &&
    reciterId === detected.reciterId
      ? {
          honorific: detected.reciterHonorific,
          current: detected.reciterCurrentHonorific,
          reciterId: detected.reciterId,
        }
      : null;

  // Keep an untouched title in step with the surah selection. Only the surah
  // name — the ayah range lives in its own field and isn't duplicated here.
  // Runs for a queued link too: its fields are filled in and corrected here in
  // exactly the same way, the worker just does the downloading afterwards.
  useEffect(() => {
    if (titleTouched || (!probed && !queueOffer)) return;
    setTitle(surahNumber ? SURAH_NAMES[Number(surahNumber) - 1] : "");
  }, [surahNumber, titleTouched, probed, queueOffer]);

  /**
   * Puts what the server read into the form. Shared by both outcomes of a
   * fetch, so a link that has to be queued is prefilled by the same rules as
   * one that could be downloaded here — including the rule that a name only
   * fills the picker when it matched somebody already in the library, and is
   * otherwise offered as a prompt.
   */
  function applyDetected(d: Detected | null, suggestedTitle: string | null) {
    // The title is the surah name, or blank — never the video's own title.
    setTitle(suggestedTitle ?? "");
    setSurahNumber(d?.surahNumber ? String(d.surahNumber) : "");
    setAyahStart(d?.ayahStart ? String(d.ayahStart) : "");
    setAyahEnd(d?.ayahEnd ? String(d.ayahEnd) : "");

    if (d?.reciterName && d.reciterNeedsConfirmation) {
      setSuggestion({
        name: d.reciterName,
        existingId: d.reciterId,
        honorific: d.reciterHonorific,
        source: d.reciterSource,
      });
    } else if (d?.reciterId) {
      // A name that resolved to somebody already in the library normally fills
      // the picker outright. It must not do that over a reciter this form was
      // opened for: that pick was stated, this one was read off a caption, and
      // silently swapping it is exactly how a recording ends up filed under the
      // wrong person. Offered instead, through the same prompt every
      // unconfirmed name goes through.
      if (initialReciterId && d.reciterId !== initialReciterId) {
        if (d.reciterName) {
          setSuggestion({
            name: d.reciterName,
            existingId: d.reciterId,
            honorific: d.reciterHonorific,
            source: d.reciterSource,
          });
        }
        // With no name to show there is nothing to offer, so the stated pick
        // stands — blank would be a worse answer than the one we were given.
      } else {
        setReciterId(d.reciterId);
      }
    }
  }

  const urlInputRef = useRef<HTMLInputElement>(null);

  /**
   * `link` is for the Paste button, which reads the clipboard and fetches in
   * the same tap: the state it has just set isn't readable until the next
   * render, so it hands the link over directly.
   */
  async function onProbe(e?: React.FormEvent, link: string = url) {
    e?.preventDefault();
    if (!link.trim() || probing) return;

    setProbing(true);
    setError(null);
    setSuccess(null);
    setAddedTrack(null);
    setProbed(null);
    setQueueOffer(null);
    // A fresh link gets a freshly generated title.
    setTitleTouched(false);
    // The reciter goes back to whatever the form opened with, like every other
    // field. Carrying the *last import's* pick into the next link is how a
    // track gets the wrong name on it, and it would sit underneath any
    // suggestion this fetch turns up — but a reciter seeded from their own page
    // isn't a leftover, it's the reason this form is open, so resetting to
    // blank there would throw away a pick nobody withdrew.
    setReciterId(initialReciterId);
    setNewReciter("");
    setNewReciterHonorific(null);
    setSuggestion(null);
    setHonorificChoice("pending");
    // Splitting is per-recording and costs a transcription pass, so it never
    // carries over to the next link.
    setSplitOnImport(false);
    setCombineContinuations(true);
    // Drop any detection still running for the previous link.
    setAyahTouched(false);
    setSurahTouched(false);
    setExcludeFatihah(false);
    // Cutting everything but the surah is decided per recording; it used to
    // arrive already ticked on the next link once its surah-only plan came in.
    setKeepOnlySurah(false);
    detection.cancel();

    try {
      const res = await fetch("/api/admin/probe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: link }),
      });
      const data = await res.json();

      if (!res.ok) {
        if (data.queueable) {
          // The server's message explains cookies, which is the fix when
          // *you* are the one running yt-dlp. Here there's a better answer a
          // tap away, so the panel below speaks instead of the banner.
          //
          // Prefilled from the metadata the server could still read, so the
          // labels get chosen now, on the phone, with the video's own title in
          // front of you — rather than being left to a worker that will be
          // guessing from the audio at 3am with nobody watching.
          setQueueOffer({
            url: link.trim(),
            preview: data.preview ?? null,
            detected: data.detected ?? null,
            suggestedTitle: data.suggestedTitle ?? null,
            existing: data.existing ?? null,
          });
          applyDetected(data.detected ?? null, data.suggestedTitle ?? null);
        } else {
          setError(data.error ?? "Could not read that link.");
        }
        return;
      }

      setProbed(data);
      // Prefill whatever the server read out of the title — all still editable.
      const d: Detected | null = data.detected;
      applyDetected(d, data.suggestedTitle ?? null);

      // The title almost never states a range even when it names the surah, so
      // this is the common case rather than a fallback. Deliberately not
      // awaited: it transcribes the whole recording, and the form is usable
      // throughout. No equivalent on the queued path — listening to the audio
      // means downloading it, which is the one thing this server can't do.
      //
      // A title naming a *single* ayah is listened to as well, because that is
      // usually an opening reference rather than the extent of the recitation:
      // "Surah Al-Hashr (59:21)" captioned 1:48 of Al-Hashr 21–24, and skipping
      // the audio here is what left it labelled 21–21 with nothing to correct
      // it — the recording was never listened to at all. A title stating a span
      // ("1-6") is taken as meant, and still skips.
      const titleNamedOneAyah = d?.ayahStart != null && d.ayahStart === d.ayahEnd;
      if ((!d?.ayahStart && !d?.ayahEnd) || titleNamedOneAyah) {
        void detection.run({ url: data.sourceUrl });
      }
    } catch {
      // A dropped connection, or a page instead of JSON — which is what the
      // proxy sends for the minute a deploy restarts the app. It used to say
      // "is the dev server still running?", on a phone.
      setError("Couldn't read that link — no signal, or the app is restarting. Try again in a minute.");
    } finally {
      setProbing(false);
    }
  }

  async function onImport(e: React.FormEvent) {
    e.preventDefault();
    if (!probed || importing) return;

    setImporting(true);
    setError(null);

    try {
      const res = await fetch("/api/admin/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: probed.sourceUrl,
          title: title.trim() || undefined,
          reciterId: reciterId && reciterId !== NEW_RECITER ? reciterId : undefined,
          reciterName: reciterId === NEW_RECITER ? newReciter : undefined,
          // Only ever sent alongside a new name. The server ignores it for an
          // existing reciter, but not sending it makes that unmistakable.
          reciterHonorific:
            reciterId === NEW_RECITER
              ? (newReciterHonorific ?? undefined)
              : undefined,
          surahNumber: surahNumber ? Number(surahNumber) : null,
          surahName: surahNumber ? SURAH_NAMES[Number(surahNumber) - 1] : null,
          ayahStart: ayahStart ? Number(ayahStart) : null,
          ayahEnd: ayahEnd ? Number(ayahEnd) : null,
          surahSource: surahNumber && (surahTouched || ayahTouched) ? "manual" : "title",
          thumbnailUrl: probed.thumbnailUrl,
          trimSilence,
          analyzeAudio,
          splitOnImport,
          combineContinuations,
          // Sent as the ranges themselves so the server doesn't have to
          // transcribe the recording a second time to find what the form
          // already knows.
          // "Keep only the surah" supersedes the Fatihah-only exclude rather
          // than stacking with it: its ranges already contain every Fatihah,
          // along with the takbir and rukuh around them.
          excludeRanges:
            keepOnlySurah && surahOnlyRanges.length > 0
              ? surahOnlyRanges
              : excludeFatihah && excludableFatihahRanges.length > 0
                ? excludableFatihahRanges
                : null,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error ?? "Import failed.");
        return;
      }

      // The server took the job rather than doing it: it has no whisper, so it
      // can't run the recitation gate, and an unverifiable import is queued for
      // the worker instead of being refused. Says "queued" rather than "added",
      // because what exists is a job and not a track — and clears the form the
      // same way, since the link is now spoken for either way.
      if (data.queued) {
        setSuccess(
          // Not "can't listen": this server ships whisper and could, but on a
          // small shared vCPU that means holding a phone's connection open for
          // the minutes it takes — which mobile data drops long before the work
          // finishes. Queueing is the choice that makes it arrive at all.
          title.trim()
            ? `Queued “${title.trim()}”. It shows below when it's ready.`
            : // Nothing to name it by yet, so the message says what will
              // happen instead of quoting an empty title.
              `Queued. It shows below when it's ready.`,
        );
        onQueued();
        setProbed(null);
        setUrl("");
        setTitle("");
        setSurahNumber("");
        setAyahStart("");
        setAyahEnd("");
        setTitleTouched(false);
        setSplitOnImport(false);
        setCombineContinuations(true);
        return;
      }

      const trim = data.trim as
        | { applied: boolean; offsetSeconds: number; reason: string | null }
        | null;
      const trimNote = trim?.applied
        ? ` Trimmed ${trim.offsetSeconds.toFixed(1)}s of talk and silence from the start.`
        : "";

      const split = data.split as
        | { applied: true; sections: { surahName: string; rakahs: number }[] }
        | { applied: false; reason: string | null }
        | null;

      if (split?.applied) {
        const names = split.sections
          .map((s) => (s.rakahs > 1 ? `${s.surahName} (${s.rakahs} rakahs)` : s.surahName))
          .join(", ");
        setSuccess(
          `Split into ${split.sections.length} tracks: ${names}.${trimNote}`,
        );
      } else if (split) {
        // Asked for but declined — say so, rather than let it look like the
        // checkbox did nothing.
        setSuccess(
          `Added “${title}” as one track — couldn't split it (${split.reason}).` +
            ` Use Split into separate tracks from the ⋮ menu to do it by hand.${trimNote}`,
        );
      } else {
        // Named by what was stored, not by what was typed: the title may have
        // been left for the audio to supply, and the range is part of how the
        // track reads everywhere else.
        const stored = (data.tracks as PlayerTrackLabel[])[0];
        const name = stored ? trackDisplayTitle(stored) : title;
        const cleanup = data.cleanup as { fatihahs: number; seconds: number } | null;
        const cleanupNote = cleanup?.fatihahs
          ? ` Took out ${cleanup.fatihahs} Al-Fatihah (${formatTime(cleanup.seconds)}) — undo it from Edit audio.`
          : "";
        const reviewNote = stored?.needsReview
          ? " It's in Needs tagging for a look before it shows in the library."
          : "";
        setSuccess(`Added “${name}”.${cleanupNote}${trimNote}${reviewNote}`);
      }
      const tracks = data.tracks as { id: string; reciterId: string }[];
      setAddedTrack({
        trackId: tracks[0].id,
        reciterId: tracks[0].reciterId,
        multiple: tracks.length > 1,
      });
      setProbed(null);
      setUrl("");
      setTitle("");
      setSurahNumber("");
      setAyahStart("");
      setAyahEnd("");
      setTitleTouched(false);
      setSplitOnImport(false);
      setCombineContinuations(true);
      router.refresh();
    } catch {
      setError("Import failed — the download may have timed out.");
    } finally {
      setImporting(false);
    }
  }

  /**
   * Hands a link this server can't download to the worker that can, with its
   * labels already on it.
   *
   * Every field is sent, not just the reciter. The queue used to ask for the
   * reciter alone on the grounds that everything else got a second chance at
   * the worker — true, but that second chance is a machine guessing from the
   * audio with nobody watching, and it lands as a draft to be corrected by
   * hand anyway. Answering here, with the video's title in front of you, is
   * both better evidence and the only moment it costs nothing.
   *
   * Blank still means "you work it out" rather than "leave it blank" — an
   * omitted title lets the worker's own probe name the track, and an omitted
   * surah lets it listen to the recitation. That's why these are sent as
   * undefined rather than null when empty: the worker distinguishes a field
   * nobody filled in from one deliberately cleared.
   */
  async function onQueue(e: React.FormEvent) {
    e.preventDefault();
    if (!queueOffer || queueing) return;

    setQueueing(true);
    setError(null);

    try {
      const res = await fetch("/api/admin/import-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: queueOffer.url,
          title: title.trim() || undefined,
          reciterId: reciterId && reciterId !== NEW_RECITER ? reciterId : undefined,
          reciterName: reciterId === NEW_RECITER ? newReciter : undefined,
          reciterHonorific:
            reciterId === NEW_RECITER ? (newReciterHonorific ?? undefined) : undefined,
          surahNumber: surahNumber ? Number(surahNumber) : undefined,
          surahName: surahNumber ? SURAH_NAMES[Number(surahNumber) - 1] : undefined,
          ayahStart: ayahStart ? Number(ayahStart) : undefined,
          ayahEnd: ayahEnd ? Number(ayahEnd) : undefined,
          // See `surahTouched`: a surah left as the caption filled it is
          // checked against the audio by the worker, one picked here is not.
          surahSource: surahNumber && (surahTouched || ayahTouched) ? "manual" : "title",
          // Sent as onImport sends them. This copy used to drop both toggles
          // and the cover, so a link that reached the queue through the bot
          // check was listened to and trimmed whatever the form said.
          thumbnailUrl: queueOffer.preview?.thumbnailUrl ?? undefined,
          trimSilence,
          analyzeAudio,
          splitOnImport,
          combineContinuations,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error ?? "Could not queue that link.");
        return;
      }

      setSuccess("Queued. It shows below when it's ready.");
      setQueueOffer(null);
      setUrl("");
      setTitle("");
      setTitleTouched(false);
      setReciterId(initialReciterId);
      setNewReciter("");
      setNewReciterHonorific(null);
      setSuggestion(null);
      setSurahNumber("");
      setAyahStart("");
      setAyahEnd("");
      setSplitOnImport(false);
      setCombineContinuations(true);
      onQueued();
    } catch {
      setError("Network error — could not queue that link.");
    } finally {
      setQueueing(false);
    }
  }

  function acceptSuggestion() {
    if (!suggestion) return;

    if (suggestion.existingId) {
      // Already in the library, so this is a selection rather than a creation.
      // Their stored title is left alone; if the source disagrees with it, the
      // offer below asks rather than assumes.
      setReciterId(suggestion.existingId);
    } else {
      setReciterId(NEW_RECITER);
      setNewReciter(suggestion.name);
      // Accepting the name accepts the title that came with it — it's shown in
      // the prompt, and this is the tap that creates the profile.
      setNewReciterHonorific(suggestion.honorific);
    }
    setSuggestion(null);
  }

  function dismissSuggestion() {
    // Back to the picker as it opened. A rejected guess leaves nothing behind
    // in the name box, or it would be imported the moment the form is
    // submitted; when the form was opened for a reciter, rejecting a name read
    // off the source is a vote for that reciter rather than for nobody.
    setSuggestion(null);
    setReciterId(initialReciterId);
    setNewReciter("");
    setNewReciterHonorific(null);
  }

  /**
   * Retitles a reciter already in the library, on request.
   *
   * Goes through the same endpoint the reciter page's own picker uses, so
   * there's one write path for the honorific and this can't drift from it.
   * Applied straight away rather than carried along with the import: it is a
   * fact about the person, not about this recording, and holding it until
   * submit would make an abandoned import quietly discard the correction.
   */
  async function applyHonorific() {
    if (!honorificOffer) return;

    setHonorificChoice("applied");
    try {
      const res = await fetch(`/api/reciters/${honorificOffer.reciterId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ honorific: honorificOffer.honorific }),
      });
      if (!res.ok) throw new Error();
      router.refresh();
    } catch {
      setHonorificChoice("pending");
      setError("Could not update the reciter's title.");
    }
  }

  return (
    <div className="space-y-5">
      <FetchOnArrival enabled={Boolean(initialUrl)} fetch={() => onProbe()} />
      <form onSubmit={onProbe} className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <input
            ref={urlInputRef}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            // Short enough to fit beside Fetch on a phone: the long form ran out
            // of room at "…or Instagran".
            placeholder="Paste a link"
            aria-label="YouTube, TikTok or Instagram link"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            inputMode="url"
            className="w-full rounded-xl border border-border bg-surface py-3 pr-11 pl-4 text-sm placeholder:text-muted focus:border-accent focus:outline-none"
          />
          {/* Clears the box for the next link, which brings Paste back. */}
          {url && !probing && (
            <button
              type="button"
              aria-label="Clear link"
              onClick={() => {
                setUrl("");
                urlInputRef.current?.focus();
              }}
              className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted"
            >
              <X size={16} />
            </button>
          )}
        </div>
        {url.trim() || probing ? (
          <button
            type="submit"
            disabled={probing || !url.trim()}
            // The page's one action once a link is in, so it looks it; grey
            // either way, it read as disabled while it was the thing to press.
            className={`flex shrink-0 items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold transition disabled:opacity-40 ${
              url.trim() && !probing ? "bg-accent text-black" : "bg-surface-2 text-text"
            }`}
          >
            {probing && <Loader2 size={16} className="animate-spin" />}
            {probing ? "Reading…" : "Fetch"}
          </button>
        ) : (
          // Empty box: Paste, which fetches as well. Adding a recitation was
          // long-press the box, Paste, then Fetch — three aims on a phone for
          // what is always the same thing. iOS still shows its own Paste
          // bubble for permission, so it's two taps, and a refusal or a
          // clipboard holding something else just puts the cursor in the box.
          <button
            type="button"
            onClick={async () => {
              const text = (await navigator.clipboard?.readText().catch(() => "")) ?? "";
              const link = text.trim().match(/https?:\/\/\S+/)?.[0];
              if (link) {
                setUrl(link);
                void onProbe(undefined, link);
              } else {
                urlInputRef.current?.focus();
              }
            }}
            className="flex shrink-0 items-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-black transition"
          >
            <ClipboardPaste size={16} />
            Paste
          </button>
        )}
      </form>

      {error && <Banner tone="error">{error}</Banner>}
      {success && <Banner tone="success">{success}</Banner>}
      {addedTrack && <ViewAddedTrackLink added={addedTrack} />}

      {/* Blocked, not broken. The link is fine; this server's address isn't,
          and the worker's is — so this reads as a handoff rather than an
          error, and asks for the one thing the handoff can't recover. */}
      {queueOffer && (
        <form
          onSubmit={onQueue}
          className="space-y-4 rounded-2xl border border-border bg-surface p-4"
        >
          <div className="text-sm">
            <p className="font-medium">YouTube won&rsquo;t serve this to the server.</p>
            <p className="mt-1 text-muted">
              It&rsquo;ll be fetched from home instead.
            </p>
          </div>

          {queueOffer.preview && (
            <div className="flex gap-3">
              {queueOffer.preview.thumbnailUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={queueOffer.preview.thumbnailUrl}
                  alt=""
                  className="h-20 w-20 shrink-0 rounded-lg object-cover"
                />
              )}
              <div className="min-w-0 flex-1 text-sm">
                <p className="line-clamp-2">{queueOffer.preview.title}</p>
                <p className="mt-0.5 text-muted">
                  {queueOffer.preview.channel ?? "Unknown source"}
                  {queueOffer.preview.durationSeconds
                    ? ` · ${formatTime(queueOffer.preview.durationSeconds)}`
                    : ""}
                </p>
                {queueOffer.existing && (
                  <p className="mt-1 text-amber-400">
                    Already in your library as “{queueOffer.existing.title}”.
                  </p>
                )}
              </div>
            </div>
          )}

          <Field label="Title">
            <input
              value={title}
              onChange={(e) => {
                setTitleTouched(true);
                setTitle(e.target.value);
              }}
              placeholder="Named from the surah"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              className="w-full rounded-lg border border-border bg-surface-2 min-h-12 px-3 py-2 text-sm placeholder:text-muted focus:border-accent focus:outline-none"
            />
          </Field>

          <ReciterField
            reciters={reciters}
            reciterId={reciterId}
            setReciterId={(v) => {
              setSuggestion(null);
              setReciterId(v);
            }}
            newReciter={newReciter}
            setNewReciter={(v) => {
              setNewReciterHonorific(null);
              setNewReciter(v);
            }}
            // The channel name, when one was readable. Offered the same way it
            // is for a probed link — as a default to accept, never as a name
            // taken from metadata on its own.
            newReciterDefault={queueOffer.preview?.channel ?? null}
            suggestion={suggestion}
            onAcceptSuggestion={acceptSuggestion}
            onDismissSuggestion={dismissSuggestion}
            newReciterHonorific={newReciterHonorific}
            honorificOffer={honorificChoice === "pending" ? honorificOffer : null}
            honorificApplied={
              honorificChoice === "applied" && honorificOffer !== null
            }
            onApplyHonorific={applyHonorific}
            onDismissHonorific={() => setHonorificChoice("dismissed")}
          />

          {/* Same rule as a probed link: several surahs named means none was
              filled in, and splitting is the honest way to take it. The
              cutting happens at the worker, where the audio is. */}
          {namedSurahs > 1 && (
            <div className="rounded-xl bg-amber-500/10 p-3">
              <p className="text-sm text-amber-300">
                The title names {namedSurahs} surahs
                {queueOffer.detected?.candidates
                  ?.map((c) => c.name)
                  .join(", ")
                  ? ` — ${queueOffer.detected.candidates.map((c) => c.name).join(", ")}`
                  : ""}
                .
              </p>
              <label className="mt-2 flex cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={splitOnImport}
                  onChange={(e) => setSplitOnImport(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
                />
                <span className="text-xs">
                  Split it into separate tracks
                  <span className="block text-muted">
                    One track per surah, each labelled for you.
                  </span>
                </span>
              </label>
            </div>
          )}

          {/* Left blank when the title named several surahs — picking one for
              a recording that spans two is how a wrong label gets in. The
              picker is how you answer it in one tap instead. */}
          {!splitOnImport && (
            <>
              {namedSurahs > 1 && (
                <CandidatePicker
                  candidates={queueOffer.detected?.candidates ?? []}
                  surahNumber={surahNumber}
                  onChoose={(candidate) => {
                    setSurahNumber(String(candidate.number));
                    setAyahStart(
                      candidate.ayahStart === null ? "" : String(candidate.ayahStart),
                    );
                    setAyahEnd(
                      candidate.ayahEnd === null ? "" : String(candidate.ayahEnd),
                    );
                  }}
                />
              )}

              <SurahField
                value={surahNumber}
                onChange={(v) => {
                  setSurahTouched(true);
                  setSurahNumber(v);
                }}
              />
              <AyahField
                surah={surahNumber}
                start={ayahStart}
                end={ayahEnd}
                onStart={(v) => {
                  setAyahTouched(true);
                  setAyahStart(v);
                }}
                onEnd={(v) => {
                  setAyahTouched(true);
                  setAyahEnd(v);
                }}
              />
              <p className="text-xs text-muted">
                {!surahNumber
                  ? "Blank: detected from the audio."
                  : surahTouched || ayahTouched
                    ? "Kept as you set it."
                    : "From the caption. The audio wins if they disagree."}
              </p>
            </>
          )}

          <button
            type="submit"
            disabled={
              queueing ||
              !reciterId ||
              (reciterId === NEW_RECITER && !newReciter.trim())
            }
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-black transition disabled:opacity-40"
          >
            {queueing && <Loader2 size={16} className="animate-spin" />}
            {queueing ? "Queueing…" : "Fetch from home"}
          </button>
        </form>
      )}

      {probed && (
        <form
          onSubmit={onImport}
          className="space-y-4 rounded-2xl border border-border bg-surface p-4"
        >
          <div className="flex gap-3">
            {probed.thumbnailUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={probed.thumbnailUrl}
                alt=""
                className="h-20 w-20 shrink-0 rounded-lg object-cover"
              />
            )}
            <div className="min-w-0 flex-1 text-sm">
              <p className="text-muted">
                {probed.uploader ?? "Unknown source"}
                {probed.durationSeconds > 0 &&
                  ` · ${formatTime(probed.durationSeconds)}`}
              </p>
              {probed.existing && (
                <p className="mt-1 text-amber-400">
                  Already in your library as “{probed.existing.title}”.
                </p>
              )}
            </div>
          </div>

          <Field label="Title">
            <input
              value={title}
              onChange={(e) => {
                setTitleTouched(true);
                setTitle(e.target.value);
              }}
              placeholder={analyzeAudio ? "Leave blank to name it after the surah" : undefined}
              className="w-full rounded-lg border border-border bg-surface-2 min-h-12 px-3 py-2 text-sm focus:border-accent focus:outline-none"
            />
          </Field>

          <ReciterField
            reciters={reciters}
            reciterId={reciterId}
            setReciterId={(v) => {
              // Choosing from the dropdown answers the prompt's question, so
              // the prompt goes — leaving both up reads as two competing
              // answers, and the one you didn't pick still looks pending.
              setSuggestion(null);
              setReciterId(v);
            }}
            newReciter={newReciter}
            setNewReciter={(v) => {
              // A title detected for one name has no claim on another, so
              // typing over the name drops it and the server falls back to
              // reading whatever the typed name itself carries.
              setNewReciterHonorific(null);
              setNewReciter(v);
            }}
            newReciterDefault={probed.uploader}
            suggestion={suggestion}
            onAcceptSuggestion={acceptSuggestion}
            onDismissSuggestion={dismissSuggestion}
            newReciterHonorific={newReciterHonorific}
            honorificOffer={honorificChoice === "pending" ? honorificOffer : null}
            honorificApplied={
              honorificChoice === "applied" && honorificOffer !== null
            }
            onApplyHonorific={applyHonorific}
            onDismissHonorific={() => setHonorificChoice("dismissed")}
          />

          {/* Several surahs named — by the title or by the audio — means the
              upload spans more than one, so nothing was filled in — picking
              one silently would mislabel it. */}
          {offerSplit && (
            <div className="rounded-xl bg-amber-500/10 p-3">
              <p className="text-sm text-amber-300">
                This recording looks like it covers{" "}
                {probed.detected?.candidates?.length ?? detection.sections.length}{" "}
                surahs.
              </p>
              <label className="mt-2 flex cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={splitOnImport}
                  onChange={(e) => setSplitOnImport(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
                />
                <span className="text-xs">
                  Split it into separate tracks
                  <span className="block text-muted">
                    One track per surah, each labelled for you.
                    {detection.unsureCount > 0 &&
                      ` · ${detection.unsureCount} unclear ${detection.unsureCount === 1 ? "part" : "parts"} flagged for review`}
                  </span>
                </span>
              </label>

              {splitOnImport && anyCombinedRakahs && (
                <label className="mt-2 flex cursor-pointer items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={!combineContinuations}
                    onChange={(e) => setCombineContinuations(!e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
                  />
                  <span className="text-xs">
                    Keep each rakah separate
                    <span className="block text-muted">
                      Instead of one track per surah.
                    </span>
                  </span>
                </label>
              )}
            </div>
          )}

          {/* Which surah this entry is for, from what the audio heard rather
              than what the title claimed. Irrelevant once the recording is
              being split up, since then every piece gets its own. */}
          {!splitOnImport && offeredSections.length > 0 && (
            <SectionPicker
              sections={offeredSections}
              surahNumber={surahNumber}
              onChoose={(section) => {
                setAyahTouched(true);
                detection.choose(section);
              }}
            />
          )}

          <SurahField
            value={surahNumber}
            onChange={(v) => {
              setSurahTouched(true);
              setSurahNumber(v);
            }}
          />

          <AyahField
            surah={surahNumber}
            start={ayahStart}
            end={ayahEnd}
            onStart={(v) => {
              setAyahTouched(true);
              setAyahStart(v);
            }}
            onEnd={(v) => {
              setAyahTouched(true);
              setAyahEnd(v);
            }}
          />
          <DetectionHint running={detection.running} note={detection.note} />

          {/* Splitting drops every Fatihah occurrence and any silence itself,
              per piece — offering these as if they still did something on
              top of that would be misleading, and applying them to the
              pre-split download would put them out of step with the pieces
              splitRecording actually cuts. */}
          {!splitOnImport && excludableFatihahRanges.length > 0 && (
            <ExcludeFatihah
              ranges={excludableFatihahRanges}
              checked={excludeFatihah}
              onChange={setExcludeFatihah}
            />
          )}

          {/* Cutting the Fatihah starts playback at the recitation already, so
              the two would be describing the same edit. */}
          {!splitOnImport && !excludeFatihah && surahOnlyRanges.length > 0 && (
            <KeepOnlySurah
              checked={keepOnlySurah}
              onChange={setKeepOnlySurah}
              offer={detection.surahOnly!}
              ranges={surahOnlyRanges}
            />
          )}
          {/* The one control that changes how long an import takes, so it says
              so. Everything else on this form is instant; this is the step
              whose cost scales with the length of the recitation. */}
          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg bg-surface-2/50 p-3">
            <input
              type="checkbox"
              checked={analyzeAudio}
              onChange={(e) => setAnalyzeAudio(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
            />
            <span className="text-sm">
              Listen to the recording
              <span className="block text-xs text-muted">
                {analyzeAudio ? (
                  <>
                    Finds the ayah range and any spoken intro ·{" "}
                    {analysisEstimate(probed.durationSeconds)}
                  </>
                ) : (
                  <>
                    Off: a blank range means the whole surah.
                  </>
                )}
              </span>
            </span>
          </label>

          {!splitOnImport && !excludeFatihah && surahOnlyRanges.length === 0 && (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg bg-surface-2/50 p-3">
              <input
                type="checkbox"
                checked={trimSilence}
                onChange={(e) => setTrimSilence(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
              />
              <span className="text-sm">
                Skip the silent lead-in
                <span className="block text-xs text-muted">
                  {/* Without a transcript this falls back to the plain silence
                      scan, which reads the waveform and can't hear talking —
                      so promising a spoken intro would be a lie. */}
                  {analyzeAudio
                    ? "Also trims a spoken intro."
                    : "Silence only."}
                </span>
              </span>
            </label>
          )}



          {/* A link is as capable of pointing at a podcast as a file picker is,
              and the import route refuses one the same way. */}
          {detection.notRecitation && (
            <Banner tone="error">
              This doesn&rsquo;t sound like Qur&rsquo;an recitation, so it
              can&rsquo;t be added.
            </Banner>
          )}

          <AlreadyHaveNotice tracks={alreadyHave} />

          <button
            type="submit"
            // One rule, shared with the explanation under the button: a
            // second copy of it here once kept the button greyed for a blank
            // title after the title stopped being required, with nothing
            // underneath to say why.
            disabled={importing || detection.notRecitation || blockedReason !== null}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-black transition hover:brightness-110 disabled:opacity-40"
          >
            {importing && <Loader2 size={16} className="animate-spin" />}
            {importing ? "Downloading & converting…" : "Add to library"}
          </button>

          {importing && (
            <p className="text-center text-xs text-muted">
              This can take a minute or two for long recitations.
            </p>
          )}

          {!importing && !detection.notRecitation && blockedReason && (
            <p className="text-center text-xs text-muted">{blockedReason}</p>
          )}
        </form>
      )}

    </div>
  );
}

// ---------------------------------------------------------------- the queue

type ImportJob = {
  id: string;
  /** Null for an uploaded file, which has `uploadName` instead. */
  sourceUrl: string | null;
  uploadName: string | null;
  status: "queued" | "claimed" | "done" | "failed";
  error: string | null;
  /** False when Retry can't work: a refused upload's file is already gone. */
  retryable?: boolean;
  trackId: string | null;
  /// Filled at queue time from the YouTube Data API — see the ImportJob model.
  /// Absent for non-YouTube links, or when no key is configured.
  previewTitle: string | null;
  previewChannel: string | null;
  previewThumbnailUrl: string | null;
  previewDurationSeconds: number | null;
  /** What a finished job made. See the GET in app/api/admin/import-jobs. */
  track: {
    title: string;
    reciterId: string;
    draft: boolean;
    needsReview: boolean;
    cut?: boolean;
  } | null;
};

const QUEUE_POLL_MS = 15_000;

/** What a row is called: the video's title, the file's name, or the link. */
function jobLabel(job: ImportJob): string {
  if (job.track) return job.track.title;
  return job.previewTitle ?? job.uploadName ?? job.sourceUrl ?? "Upload";
}

/**
 * Everything queued from this screen — links and uploads — from waiting to
 * done.
 *
 * Finished rows stay for a day with a way to the track, because "it vanished
 * from the list" was the only sign an import had worked, and it was the same
 * sign as the list being refetched. A failed row offers Retry where retrying
 * can help, which used to mean pasting the link again and, for an upload,
 * was impossible.
 */
function ImportQueue({ version }: { version: number }) {
  const router = useRouter();
  const [jobs, setJobs] = useState<ImportJob[]>([]);
  const [acting, setActing] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null);
  /** Bumped when a review saves, so the row's "part was cut" catches up. */
  const [refreshAfterReview, setRefreshAfterReview] = useState(0);

  // Returns the rows rather than setting them, so the effect below can set
  // state from a .then() callback — setState directly in an effect body is an
  // error here, and the rule can't see through an await.
  const load = useCallback(async (): Promise<ImportJob[] | null> => {
    try {
      const res = await fetch("/api/admin/import-jobs");
      if (!res.ok) return null;
      const data = await res.json();
      return data.jobs ?? [];
    } catch {
      // A queue that can't be listed is not worth an error banner over the
      // form; the next poll picks it up.
      return null;
    }
  }, []);

  useEffect(() => {
    load().then((rows) => {
      if (rows) setJobs(rows);
    });
  }, [load, version, refreshAfterReview]);

  // Only while something is actually outstanding. A finished queue has no
  // reason to keep waking the phone's radio up.
  const outstanding = jobs.some((j) => j.status === "queued" || j.status === "claimed");
  useEffect(() => {
    if (!outstanding) return;
    const id = setInterval(
      () =>
        load().then((rows) => {
          if (!rows) return;
          // A job that finished since the last poll changed the library
          // underneath every other screen; refresh once, not every poll.
          const finishedNow = rows.some(
            (r) => r.status === "done" && jobs.find((j) => j.id === r.id)?.status !== "done",
          );
          setJobs(rows);
          if (finishedNow) router.refresh();
        }),
      QUEUE_POLL_MS,
    );
    return () => clearInterval(id);
  }, [outstanding, load, jobs, router]);

  if (jobs.length === 0) return null;

  async function act(id: string, method: "DELETE" | "PATCH") {
    setActing(id);
    setRowError(null);
    try {
      const res = await fetch(`/api/admin/import-jobs?id=${encodeURIComponent(id)}`, { method });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setRowError({ id, message: data.error ?? "That didn't work — try again." });
        return;
      }
      const rows = await load();
      if (rows) setJobs(rows);
      if (method === "DELETE") router.refresh();
    } catch {
      setRowError({ id, message: "Network error — try again." });
    } finally {
      setActing(null);
    }
  }

  return (
    <div className="rounded-2xl border border-border bg-surface p-4">
      <p className="text-sm font-medium">Recently added</p>
      <ul className="mt-3 space-y-3">
        {jobs.map((job) => (
          <li key={job.id} className="flex items-start gap-3">
            {job.previewThumbnailUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={job.previewThumbnailUrl}
                alt=""
                // 16:9 cropped to fill, so a row's height doesn't depend on
                // which thumbnail size the API happened to have.
                className="mt-0.5 h-9 w-16 shrink-0 rounded object-cover"
              />
            )}
            <div className="min-w-0 flex-1 text-sm">
              <p className={job.previewTitle || job.track || job.uploadName ? "truncate" : "truncate text-muted"}>
                {jobLabel(job)}
              </p>
              {job.status !== "done" && (job.previewChannel || job.previewDurationSeconds) && (
                <p className="mt-0.5 truncate text-xs text-muted">
                  {[job.previewChannel, job.previewDurationSeconds
                    ? formatTime(job.previewDurationSeconds)
                    : null]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
              <p
                className={
                  job.status === "failed"
                    ? "mt-0.5 text-xs text-red-400"
                    : job.status === "done"
                      ? "mt-0.5 text-xs text-accent"
                      : "mt-0.5 text-xs text-muted"
                }
              >
                {job.status === "claimed"
                  ? "Listening and filing it now…"
                  : job.status === "failed"
                    ? (job.error ?? "Failed.")
                    : job.status === "done"
                      ? !job.track
                        ? "Added, and since deleted."
                        : job.track.draft
                        ? "Added as a draft — waiting for you in Library."
                        : job.track.needsReview
                          ? "Added — not sure of the surah. Check it."
                          : job.track.cut
                            ? "Added — part was cut out. Check it."
                            : "Added."
                      : job.uploadName
                        ? "Uploaded — waiting in line."
                        : "Queued — waiting in line."}
              </p>
              {rowError?.id === job.id && (
                <p className="mt-0.5 text-xs text-red-400">{rowError.message}</p>
              )}
            </div>
            <div className="flex shrink-0 items-center">
              {/* Straight into Review: what it was heard as and what was
                  cut, each piece playable. Amber when there is something to
                  check, which is the case the user said they couldn't trust. */}
              {job.status === "done" && job.track && job.trackId && (
                <ReviewButton
                  trackId={job.trackId}
                  attention={job.track.draft || job.track.needsReview || Boolean(job.track.cut)}
                  onSaved={() => setRefreshAfterReview((n) => n + 1)}
                />
              )}
              {job.status === "failed" && job.retryable !== false && (
                <button
                  type="button"
                  disabled={acting === job.id}
                  onClick={() => void act(job.id, "PATCH")}
                  className="min-h-12 px-2 text-sm text-accent disabled:opacity-40"
                >
                  Retry
                </button>
              )}
              {/* A job mid-fetch has no button: the worker is already spending
                  a download on it, and the route refuses the delete anyway. */}
              {(job.status === "queued" || job.status === "failed") && (
                <button
                  type="button"
                  disabled={acting === job.id}
                  onClick={() => void act(job.id, "DELETE")}
                  className="min-h-12 px-2 text-sm text-muted transition hover:text-text disabled:opacity-40"
                >
                  Remove
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ------------------------------------------------------------ review button

const ReviewSheet = lazy(() => import("@/components/review-sheet"));
const TrackTrimSheet = lazy(() => import("@/components/track-trim-sheet"));
const TrackEditDialog = lazy(() => import("@/components/track-edit-dialog"));

/**
 * A finished upload's way into Review, from the row it finished on. Amber
 * "Review" when there's something to check — a draft, a label the detector
 * wasn't sure of, a cut it made — and a quiet "Looks right" otherwise, which
 * still opens it: trust is checked, not assumed.
 *
 * The row only holds a summary of the track, so the full one is fetched on
 * the tap, from the same route the player refreshes its queue through.
 */
function ReviewButton({
  trackId,
  attention,
  onSaved,
}: {
  trackId: string;
  attention: boolean;
  onSaved: () => void;
}) {
  const router = useRouter();
  const showToast = useToast();
  const [track, setTrack] = useState<PlayerTrack | null>(null);
  const [panel, setPanel] = useState<"review" | "trim" | "details" | null>(null);
  const [loading, setLoading] = useState(false);

  async function open() {
    if (loading) return;
    setLoading(true);
    void import("@/components/review-sheet");
    const res = await fetch(`/api/tracks/refresh?drafts=1&ids=${encodeURIComponent(trackId)}`).catch(() => null);
    const data = res?.ok ? await res.json().catch(() => null) : null;
    setLoading(false);
    const found = (data?.tracks as PlayerTrack[] | undefined)?.[0];
    if (!found) {
      // A tap that does nothing reads as a broken button.
      showToast(res?.ok ? "That recitation isn't in the library any more." : "Couldn't open it. Check your connection and try again.");
      return;
    }
    setTrack(found);
    setPanel("review");
  }

  const done = (changed: boolean) => {
    setPanel(null);
    if (changed) {
      onSaved();
      router.refresh();
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void open()}
        className={`flex min-h-10 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition active:scale-95 ${
          attention ? "bg-amber-500 text-amber-950" : "bg-accent/15 text-accent"
        }`}
      >
        {loading && <Loader2 size={14} className="animate-spin" />}
        {attention ? "Review" : "Looks right"}
      </button>
      <Suspense fallback={null}>
        {track && panel === "review" && (
          <ReviewSheet
            track={track}
            onClose={done}
            onCutByHand={() => setPanel("trim")}
            onFixLabel={() => setPanel("details")}
          />
        )}
        {track && panel === "trim" && <TrackTrimSheet track={track} onClose={done} />}
        {track && panel === "details" && <TrackEditDialog track={track} onClose={done} />}
      </Suspense>
    </>
  );
}

// --------------------------------------------------------------- file upload

/**
 * How long the picked file runs, read in the browser before it is sent.
 *
 * The upload route measures this too and is the one that decides, but it can
 * only do so after the whole file has arrived — several minutes of phone
 * tethering for a 300MB recording, to be told no at the end of it. This is the
 * same answer, a moment after the file picker closes.
 *
 * Null when the browser can't decode the container. That isn't a rejection:
 * ffprobe reads formats Safari won't, so an unreadable file is left to the
 * server rather than refused here.
 */
function readDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    const finish = (seconds: number | null) => {
      URL.revokeObjectURL(url);
      resolve(seconds);
    };

    // Safari reads neither event for some files it can't decode (ogg/opus),
    // and the form sat on "reading length…" for good. After this long the
    // length is simply unknown and the server checks it instead.
    let done = false;
    const once = (seconds: number | null) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      finish(seconds);
    };
    const timer = window.setTimeout(() => once(null), 8000);
    audio.preload = "metadata";
    audio.onloadedmetadata = () =>
      once(Number.isFinite(audio.duration) ? audio.duration : null);
    audio.onerror = () => once(null);
    audio.src = url;
  });
}

function FileUpload({
  reciters,
  initialReciterId,
  queueMode,
  onQueued,
}: {
  reciters: ReciterSummary[];
  initialReciterId: string;
  queueMode: boolean;
  onQueued: () => void;
}) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [reciterId, setReciterId] = useState(initialReciterId);
  const [newReciter, setNewReciter] = useState("");
  const [surahNumber, setSurahNumber] = useState("");
  const [ayahStart, setAyahStart] = useState("");
  const [ayahEnd, setAyahEnd] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [addedTrack, setAddedTrack] = useState<AddedTrack | null>(null);
  const [ayahTouched, setAyahTouched] = useState(false);
  // Once the title is edited by hand, stop rewriting it underneath the user.
  // Same idea as the link form's copy of this flag.
  const [titleTouched, setTitleTouched] = useState(false);
  const [excludeFatihah, setExcludeFatihah] = useState(false);
  // See the note on the link form's copy of this: opt-in, because it takes
  // minutes out of a recording rather than trimming dead air.
  const [keepOnlySurah, setKeepOnlySurah] = useState(false);
  const [trimSilence, setTrimSilence] = useState(true);
  // See the link form's copy: the one control here that costs real time.
  const [analyzeAudio, setAnalyzeAudio] = useState(true);
  const [splitOnUpload, setSplitOnUpload] = useState(false);
  const [combineContinuations, setCombineContinuations] = useState(true);
  // Where the worker does the listening, the surah, range and title are
  // optional extras rather than the form — tucked away unless already filled.
  const [showDetails, setShowDetails] = useState(false);
  /** Set when the picked file is longer than an upload may be. */
  const [tooLong, setTooLong] = useState<string | null>(null);
  /** Length of the picked file, shown on the picker before anything is sent. */
  const [pickedSeconds, setPickedSeconds] = useState<number | null>(null);
  /** 0–1 while the file is going up. Null when nothing is in flight. */
  const [sent, setSent] = useState<number | null>(null);
  // What the last picked file's name filled in, so picking another clears it:
  // seeding only ran while the title was empty, so a second file inherited
  // the first one's surah, title and range — sent as if typed, which made the
  // worker publish it under the first file's label. Hand-typed fields stay.
  const seededRef = useRef<{ title: boolean; surah: boolean; range: boolean; reciter: string | null }>({
    title: false,
    surah: false,
    range: false,
    reciter: null,
  });
  // Which pick a length reading belongs to; a late one for an earlier file
  // used to land on the new one, tooLong refusal included.
  const pickRef = useRef(0);
  // Same check as the link form; see useAlreadyHave.
  const alreadyHave = useAlreadyHave(
    file && reciterId !== NEW_RECITER ? reciterId : "",
    surahNumber,
    ayahStart,
    ayahEnd,
  );

  const detection = useAyahDetection({
    surahNumber,
    ayahStart,
    ayahEnd,
    ayahTouched,
    setSurahNumber,
    setAyahStart,
    setAyahEnd,
  });

  const excludableFatihahRanges = fatihahRangesToExclude(
    detection.fatihahRanges,
    surahNumber,
  );
  // A phone recording of a prayer arrives here rather than through a link, so
  // this is the path that most needs it. Same gate as the link form: only for
  // the surah being filed, and off entirely when the recording is being split.
  const surahOnlyRanges =
    !splitOnUpload &&
    detection.surahOnly &&
    surahNumber &&
    Number(surahNumber) === detection.surahOnly.surahNumber
      ? detection.surahOnly.excludeRanges
      : [];
  // Several pieces are a choice; one piece is a suggestion the form wasn't
  // confident enough to apply itself. Both are offered the same way.
  const offeredSections = detection.multipleSurahs
    ? detection.sections
    : detection.suggestion
      ? [detection.suggestion]
      : [];
  const anyCombinedRakahs = detection.sections.some((s) => s.rakahs > 1);

  // Keep an untouched title in step with the surah selection — same rule as
  // the link form. Runs after the filename seed below too: picking a surah
  // by hand should win over whatever a filename guessed.
  useEffect(() => {
    if (titleTouched) return;
    setTitle(surahNumber ? SURAH_NAMES[Number(surahNumber) - 1] : "");
  }, [surahNumber, titleTouched]);

  /**
   * Why the submit button is greyed out, or null when it isn't. See the link
   * form's copy — same reasoning, and the file picker adds one more step that
   * can be missing.
   *
   * `tooLong` and a refused recitation both already say their piece on screen,
   * so they're left out rather than said twice.
   */
  // No title condition, deliberately: an untitled upload is named by the
  // recitation itself (see lib/upload-pipeline.ts), which is the whole point
  // of being able to send one straight off the phone without waiting for the
  // detection below to come back first. The reciter stays required — nothing
  // in the audio can answer that, and nothing is allowed to guess it.
  const blockedReason = !file
    ? "Choose a file first."
    : !reciterId
      ? "Pick a reciter first — the list is above."
      : reciterId === NEW_RECITER && !newReciter.trim()
        ? "Type the new reciter's name first."
        : ayahRangeProblem(
            surahNumber ? Number(surahNumber) : null,
            ayahStart ? Number(ayahStart) : null,
            ayahEnd ? Number(ayahEnd) : null,
          );

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!file || busy) return;

    setBusy(true);
    setError(null);
    setSuccess(null);
    setAddedTrack(null);
    setSent(0);

    // Plain strings either way: they go out as multipart fields or as the
    // direct route's JSON, and lib/upload-options.ts reads both the same.
    const fields: Record<string, string> = {};
    // Omitted rather than sent empty: the server reads an absent title as
    // "name it from the recitation", and "" would have to mean the same thing
    // in two places to stay true.
    if (title.trim()) fields.title = title.trim();
    if (reciterId && reciterId !== NEW_RECITER) fields.reciterId = reciterId;
    if (reciterId === NEW_RECITER) fields.reciterName = newReciter;
    if (surahNumber) {
      fields.surahNumber = surahNumber;
      fields.surahName = SURAH_NAMES[Number(surahNumber) - 1];
    }
    if (ayahStart) fields.ayahStart = ayahStart;
    if (ayahEnd) fields.ayahEnd = ayahEnd;
    if (splitOnUpload) {
      fields.splitOnUpload = "true";
      fields.combineContinuations = String(combineContinuations);
    }
    fields.trimSilence = String(trimSilence);
    fields.analyzeAudio = String(analyzeAudio);
    // JSON in a form field: multipart carries strings, and the server would
    // rather parse one value than reassemble loose numbers.
    // Keeping only the surah supersedes the Fatihah-only cut: its ranges
    // already contain every Fatihah, plus the takbir and rukuh around them.
    if (keepOnlySurah && surahOnlyRanges.length > 0) {
      fields.excludeRanges = JSON.stringify(surahOnlyRanges);
    } else if (excludeFatihah && excludableFatihahRanges.length > 0) {
      fields.excludeRanges = JSON.stringify(excludableFatihahRanges);
    }

    try {
      const res = await sendUpload(file, fields, setSent);
      const data = res.data;

      if (!res.ok) {
        setError((data.error as string) ?? "Upload failed.");
        // The queue step may have reached the server even though its answer
        // didn't come back; the list below only refetches when told to, so
        // "if it doesn't appear in the list below" needs it told.
        if (res.status === 0) onQueued();
        return;
      }

      // Taken, not done: the server has no whisper, so it can't run the
      // recitation gate. The file is in storage and the worker will check it,
      // cut it and file it. Says so rather than claiming a track exists.
      if (data.queued) {
        setSuccess(
          // Not "can't listen": this server ships whisper and could, but on a
          // small shared vCPU that means holding a phone's connection open for
          // the minutes it takes — which mobile data drops long before the work
          // finishes. Queueing is the choice that makes it arrive at all.
          //
          // Never quotes an empty title: with none typed, the worker names it.
          title.trim()
            ? `Uploaded “${title.trim()}”. It shows below when it's ready.`
            : `Uploaded. It shows below when it's ready.`,
        );
        onQueued();
        setFile(null);
        setPickedSeconds(null);
        setTitle("");
        setTitleTouched(false);
        setSurahNumber("");
        setAyahStart("");
        setAyahEnd("");
        setAyahTouched(false);
        setExcludeFatihah(false);
        setKeepOnlySurah(false);
        setSplitOnUpload(false);
        detection.cancel();
        return;
      }

      const split = data.split as
        | { applied: true; sections: { surahName: string; rakahs: number }[] }
        | { applied: false; reason: string | null }
        | null;

      const trim = data.trim as
        | { applied: boolean; offsetSeconds: number; reason: string | null }
        | null;
      const trimNote = trim?.applied
        ? ` Trimmed ${trim.offsetSeconds.toFixed(1)}s of talk and silence from the start.`
        : "";

      // Read back off the track rather than off the form: with the title left
      // blank, what it ended up called is the one thing the form doesn't know
      // — and saying “Added “”” would be the obvious way to get this wrong.
      const created = data.track as
        | { title: string; surahNumber: number | null; needsReview: boolean }
        | null;
      const added = created?.title ?? title.trim();
      // Only when the audio did the naming. A track it couldn't place is in
      // the tagging queue, and that has to be said here: it is the one outcome
      // where something is still owed, and the queue is a tab away.
      const namedNote = title.trim()
        ? ""
        : created?.surahNumber
          ? " Named from the recitation."
          : " Couldn't name it from the recitation — it's in Needs tagging.";

      if (split?.applied) {
        const names = split.sections
          .map((s) => (s.rakahs > 1 ? `${s.surahName} (${s.rakahs} rakahs)` : s.surahName))
          .join(", ");
        setSuccess(`Split into ${split.sections.length} tracks: ${names}.`);
      } else if (split) {
        setSuccess(
          `Added “${added}” as one track — couldn't split it (${split.reason}).`,
        );
      } else {
        setSuccess(`Added “${added}” to your library.${namedNote}${trimNote}`);
      }
      const tracks = data.tracks as { id: string; reciterId: string }[];
      setAddedTrack({
        trackId: tracks[0].id,
        reciterId: tracks[0].reciterId,
        multiple: tracks.length > 1,
      });
      setTitle("");
      setTitleTouched(false);
      setSurahNumber("");
      setAyahStart("");
      setAyahEnd("");
      setFile(null);
      // The last file's "Ayat 1–9, from the audio." went on showing under an
      // empty form, as if it described the next one (Nov 2026).
      detection.cancel();
      setSplitOnUpload(false);
      setCombineContinuations(true);
      router.refresh();
    } catch {
      setError("Upload failed.");
    } finally {
      setBusy(false);
    }
  }

  /**
   * Everything that happens the moment a file is chosen — by tapping, or by
   * dropping one on the box. Lifted out of the input's onChange so both routes
   * run identical code; a drop that skipped the duration check or the detection
   * kickoff would be a second, quietly different way to add a recording.
   */
  function handlePicked(picked: File | null) {

                        setFile(picked);
            detection.cancel();
            setAyahTouched(false);
            setTitleTouched(false);
            setExcludeFatihah(false);
            setSplitOnUpload(false);
            setCombineContinuations(true);
            setTooLong(null);
            setError(null);
            // The last upload's "Added …" belongs to that file. Left up, it sat
            // under the next file's refusal and read as if this one had gone in.
            setSuccess(null);
            setAddedTrack(null);
            setPickedSeconds(null);
            const pick = ++pickRef.current;
            const seeded = seededRef.current;
            const clearTitle = seeded.title && !titleTouched;
            const clearRange = seeded.range && !ayahTouched;
            // What the last file's detection filled in goes with that file.
            const fromDetection = ayahTouched
              ? { surah: false, range: false }
              : detection.forget({ surah: surahNumber, start: ayahStart, end: ayahEnd });
            const titleNow = clearTitle ? "" : title;
            const rangeNow = clearRange || fromDetection.range ? "" : ayahStart || ayahEnd;
            if (clearTitle) setTitle("");
            if (seeded.surah) setSurahNumber("");
            if (clearRange) {
              setAyahStart("");
              setAyahEnd("");
            }
            // Only if it's still the one the filename picked.
            if (seeded.reciter && seeded.reciter === reciterId) setReciterId(initialReciterId);
            seededRef.current = { title: false, surah: false, range: false, reciter: null };
            if (!picked) return;

            // Whether anything already says which ayat these are. Tracked here
            // rather than read back off state because the setters below haven't
            // committed yet by the time this decides.
            let rangeKnown = Boolean(rangeNow);

            // Seed the fields from the filename so there's less to type.
            if (!titleNow) {
              const base = picked.name.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ");

              const d = parseTitle(base);
              if (d.surahNumber) {
                setSurahNumber(String(d.surahNumber));
                seededRef.current.surah = true;
              }
              if (d.ayahStart) {
                setAyahStart(String(d.ayahStart));
                rangeKnown = true;
                seededRef.current.range = true;
              }
              if (d.ayahEnd) {
                setAyahEnd(String(d.ayahEnd));
                rangeKnown = true;
                seededRef.current.range = true;
              }

              // Only when the filename actually names a surah. It used to fall
              // back to the filename itself, which on a phone capture means a
              // track called "AUDIO 2026 09 12 WA0003" — a label worse than
              // none, and one that had to be deleted by hand before the
              // recitation could be left to name itself.
              if (d.surahName) {
                setTitle(d.surahName);
                seededRef.current.title = true;
              }

              // A filename is a weak source for a person's name, so it only
              // counts when it resolves to a reciter already in the library.
              // Weaker still than a caption, so it never overrides a reciter
              // the form was opened for. There is no prompt on this tab to
              // offer it through, and a filename is not grounds to overrule a
              // pick that was made on purpose.
              const guess = extractReciter({
                title: base,
                knownReciters: reciters,
              });
              if (guess?.existingId && !initialReciterId) {
                setReciterId(guess.existingId);
                seededRef.current.reciter = guess.existingId;
              }
            }

            // Length is settled before anything is sent anywhere. Detection
            // waits on it rather than racing it: a two-hour file is going to be
            // refused on submit regardless of what the recitation check says,
            // and transcribing it first would only make the refusal slower.
            void readDuration(picked).then((seconds) => {
              if (pick !== pickRef.current) return;
              setPickedSeconds(seconds);
              if (seconds !== null && seconds > MAX_UPLOAD_SECONDS) {
                setTooLong(tooLongMessage(seconds));
                return;
              }

              // Filenames state a range far less often than they name a surah,
              // so this is where an uploaded recording usually gets one — and,
              // since the same request answers whether this is recitation at
              // all, where a podcast gets stopped before the Add button. A
              // filename that already stated a range skips this and is caught
              // by the upload route instead; the server is the gate either way.
              // The file is sent again on submit; that costs a second trip over
              // the local network and saves keeping a half-uploaded file
              // server-side.
              // On a queueing server detection answers "deferred" and nothing
              // else — after receiving the whole file. That was a full extra
              // upload of every recording over mobile data, for nothing.
              if (rangeKnown || queueMode) return;
              const body = new FormData();
              body.set("file", picked);
              void detection.run(body);
            });
            }

  const detailsOpen =
    !queueMode || showDetails || Boolean(title || surahNumber || ayahStart || ayahEnd);

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <Field label="Audio or video file">
        <AudioFilePicker
          file={file}
          seconds={pickedSeconds}
          accept="audio/*,.mp3,.m4a,.aac,.ogg,.opus,.wav,video/*,.mov,.mp4,.m4v"
          onPick={handlePicked}
        />
      </Field>

      {queueMode && (
        <>
          <ReciterField
            reciters={reciters}
            reciterId={reciterId}
            setReciterId={setReciterId}
            newReciter={newReciter}
            setNewReciter={setNewReciter}
            newReciterDefault={null}
          />
          {/* The worker reads the surah, range and title off the audio, so on
              this server they are extras for when you already know better —
              not three fields standing between a phone and the Add button. */}
          {!detailsOpen && (
            <button
              type="button"
              onClick={() => setShowDetails(true)}
              className="flex min-h-12 w-full items-center justify-between rounded-lg border border-border px-3 text-sm text-muted"
            >
              Already know the surah? Add it (optional)
              <ArrowRight size={16} />
            </button>
          )}
        </>
      )}

      {detailsOpen && (
      <>
      <Field label="Title (optional)">
        <input
          value={title}
          onChange={(e) => {
            setTitleTouched(true);
            setTitle(e.target.value);
          }}
          placeholder="Read from the recitation"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          className="w-full rounded-lg border border-border bg-surface min-h-12 px-3 py-2 text-sm placeholder:text-muted focus:border-accent focus:outline-none"
        />
        
      </Field>

      {!queueMode && (
        <ReciterField
          reciters={reciters}
          reciterId={reciterId}
          setReciterId={setReciterId}
          newReciter={newReciter}
          setNewReciter={setNewReciter}
          newReciterDefault={null}
        />
      )}

      {/* Several surahs found in the audio means the upload spans more than
          one — offer every piece as its own track rather than forcing one
          label onto the whole file. */}
      {detection.multipleSurahs && (
        <div className="rounded-xl bg-amber-500/10 p-3">
          <p className="text-sm text-amber-300">
            This recording looks like it covers {detection.sections.length} surahs.
          </p>
          <label className="mt-2 flex cursor-pointer items-start gap-2.5">
            <input
              type="checkbox"
              checked={splitOnUpload}
              onChange={(e) => setSplitOnUpload(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
            />
            <span className="text-xs">
              Split it into separate tracks
              <span className="block text-muted">
                One track per surah, each labelled for you.
                {detection.unsureCount > 0 &&
                  ` · ${detection.unsureCount} unclear ${detection.unsureCount === 1 ? "part" : "parts"} flagged for review`}
              </span>
            </span>
          </label>

          {splitOnUpload && anyCombinedRakahs && (
            <label className="mt-2 flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={!combineContinuations}
                onChange={(e) => setCombineContinuations(!e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
              />
              <span className="text-xs">
                Keep each rakah separate
                <span className="block text-muted">
                  Instead of one track per surah.
                </span>
              </span>
            </label>
          )}
        </div>
      )}

      {/* Which surah this entry is for, from what the audio heard. Irrelevant
          once the recording is being split up, since then every piece gets
          its own. */}
      {!splitOnUpload && offeredSections.length > 0 && (
        <SectionPicker
          sections={offeredSections}
          surahNumber={surahNumber}
          onChoose={(section) => {
            setAyahTouched(true);
            detection.choose(section);
          }}
        />
      )}

      <SurahField
        value={surahNumber}
        onChange={(value) => {
          // Picked by hand: the next file's filename doesn't clear it.
          seededRef.current.surah = false;
          setSurahNumber(value);
        }}
      />

      <AyahField
        surah={surahNumber}
        start={ayahStart}
        end={ayahEnd}
        onStart={(v) => {
          setAyahTouched(true);
          setAyahStart(v);
        }}
        onEnd={(v) => {
          setAyahTouched(true);
          setAyahEnd(v);
        }}
      />
      <DetectionHint running={detection.running} note={detection.note} />
      </>
      )}

      {/* Splitting already drops every Fatihah occurrence per piece. Where the
          recording is a prayer, the whole-rakah cut is offered instead of the
          Fatihah-only one, which it contains. */}
      {!splitOnUpload && surahOnlyRanges.length > 0 && (
        <KeepOnlySurah
          checked={keepOnlySurah}
          onChange={setKeepOnlySurah}
          offer={detection.surahOnly!}
          ranges={surahOnlyRanges}
        />
      )}
      {!splitOnUpload &&
        surahOnlyRanges.length === 0 &&
        excludableFatihahRanges.length > 0 && (
          <ExcludeFatihah
            ranges={excludableFatihahRanges}
            checked={excludeFatihah}
            onChange={setExcludeFatihah}
          />
        )}

      {/* Same rule as the link form's copy of this: cutting the Fatihah or
          keeping only the surah already starts playback at the recitation, so
          a separate trim toggle would be describing the same edit twice. */}
      {/* See the link form's copy: the one control that costs real time. Not
          offered where the worker runs it: there it costs the phone nothing,
          and turning it off only trades a named track for an unnamed one. */}
      {!queueMode && (
      <label className="flex cursor-pointer items-start gap-2.5 rounded-lg bg-surface-2/50 p-3">
        <input
          type="checkbox"
          checked={analyzeAudio}
          onChange={(e) => setAnalyzeAudio(e.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
        />
        <span className="text-sm">
          Listen to the recording
          <span className="block text-xs text-muted">
            {analyzeAudio ? (
              <>
                Finds the ayah range and any spoken intro ·{" "}
                {analysisEstimate(pickedSeconds ?? 0)}
              </>
            ) : (
              <>
                Off: a blank range means the whole surah.
              </>
            )}
          </span>
        </span>
      </label>
      )}

      {!queueMode && !splitOnUpload && !excludeFatihah && surahOnlyRanges.length === 0 && (
        <label className="flex cursor-pointer items-start gap-2.5 rounded-lg bg-surface-2/50 p-3">
          <input
            type="checkbox"
            checked={trimSilence}
            onChange={(e) => setTrimSilence(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
          />
          <span className="text-sm">
            Skip the silent lead-in
            <span className="block text-xs text-muted">
              {analyzeAudio
                ? "Also trims a spoken intro."
                : "Silence only."}
            </span>
          </span>
        </label>
      )}

      <AlreadyHaveNotice tracks={alreadyHave} />

      {/* Both of these are refusals rather than notes, so they read as errors
          and the button below goes with them. */}
      {tooLong && <Banner tone="error">{tooLong}</Banner>}
      {detection.notRecitation && (
        <Banner tone="error">
          This doesn&rsquo;t sound like Qur&rsquo;an recitation, so it
              can&rsquo;t be added.
        </Banner>
      )}
      {error && <Banner tone="error">{error}</Banner>}
      {success && <Banner tone="success">{success}</Banner>}
      {addedTrack && <ViewAddedTrackLink added={addedTrack} />}

      <button
        type="submit"
        disabled={
          busy ||
          !file ||
          Boolean(tooLong) ||
          detection.notRecitation ||
          // `blockedReason` and nothing besides, as on the link form. This
          // also required a title — so an untitled upload, which the form
          // says is fine, could not be sent unless the filename named a surah.
          blockedReason !== null
        }
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-black transition hover:brightness-110 disabled:opacity-40"
      >
        {busy && <Loader2 size={16} className="animate-spin" />}
        {/* Three states, not two: sending bytes, then the wait while the
            server transcodes and checks the recitation, which on a long
            recording is the longer half and has nothing to count. Saying so
            beats a spinner that looks stuck at 100%. */}
        {!busy
          ? "Add to library"
          : sent !== null && sent < 1
            ? `Uploading ${Math.round(sent * 100)}%`
            : queueMode
              ? "Adding to the list…"
              : "Checking the recitation…"}
      </button>

      {!busy && !tooLong && !detection.notRecitation && blockedReason && (
        <p className="text-center text-xs text-muted">{blockedReason}</p>
      )}
    </form>
  );
}

// -------------------------------------------------------------- shared bits

/**
 * Reciter picker with an inline "new reciter" escape hatch. Stays local to the
 * import flow — the edit dialog only reassigns among reciters you already have.
 */
function ReciterField({
  reciters,
  reciterId,
  setReciterId,
  newReciter,
  setNewReciter,
  newReciterDefault,
  suggestion = null,
  onAcceptSuggestion,
  onDismissSuggestion,
  newReciterHonorific = null,
  honorificOffer = null,
  honorificApplied = false,
  onApplyHonorific,
  onDismissHonorific,
}: {
  reciters: ReciterSummary[];
  reciterId: string;
  setReciterId: (v: string) => void;
  newReciter: string;
  setNewReciter: (v: string) => void;
  /** Seeds the name box when "New reciter…" is chosen by hand. */
  newReciterDefault: string | null;
  /** A detected name awaiting a yes/no. Absent on the upload tab. */
  suggestion?: ReciterSuggestion | null;
  onAcceptSuggestion?: () => void;
  onDismissSuggestion?: () => void;
  /** The title a reciter about to be created will be given. */
  newReciterHonorific?: string | null;
  /** A title the source disagrees with, for a reciter you already have. */
  honorificOffer?: { honorific: string; current: string } | null;
  honorificApplied?: boolean;
  onApplyHonorific?: () => void;
  onDismissHonorific?: () => void;
}) {
  return (
    <Field label="Reciter">
      <select
        value={reciterId}
        onChange={(e) => {
          setReciterId(e.target.value);
        }}
        className="w-full rounded-lg border border-border bg-surface h-12 px-3 py-2 text-sm focus:border-accent focus:outline-none"
      >
        <option value="">Select a reciter…</option>
        {reciters.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
        <option value={NEW_RECITER}>＋ New reciter…</option>
      </select>

      {/* A guess that can't apply itself, offered rather than imposed. Anything
          that would create a reciter profile lands here, so a misread name
          costs a dismissal instead of a row to clean up later. */}
      {suggestion && (
        <div className="mt-2 rounded-lg border border-accent/30 bg-accent/5 p-3">
          <p className="text-sm">
            Detected:{" "}
            <span className="font-medium">
              {suggestion.honorific
                ? addressOf(suggestion.name, suggestion.honorific)
                : suggestion.name}
            </span>
          </p>
          <p className="mt-0.5 text-xs text-muted">
            {suggestion.existingId
              ? "Already in your library."
              : "Not in your library yet."}
            {/* Said out loud, because accepting the name accepts this too —
                and because it's the one thing here taken from the caption on
                purpose rather than in spite of it. */}
            {suggestion.honorific &&
              !suggestion.existingId &&
              ` The source calls them ${suggestion.honorific}.`}
            {suggestion.source === "description" &&
              " Read from the description, so it's worth a look."}
          </p>
          <div className="mt-2.5 flex gap-2">
            <button
              type="button"
              onClick={onAcceptSuggestion}
              className="min-h-12 flex-1 rounded-lg bg-accent px-3 text-sm font-semibold text-black transition hover:brightness-110"
            >
              {suggestion.existingId ? "Use this reciter" : "Add as new reciter"}
            </button>
            <button
              type="button"
              onClick={onDismissSuggestion}
              className="min-h-12 rounded-lg bg-surface-2 px-4 text-sm font-medium transition hover:bg-surface-2/70"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* A reciter you already have, addressed differently by the source. Never
          applied on its own: their profile may say what it says because it was
          set there by hand, and a caption is not grounds to overrule that. */}
      {honorificOffer && !honorificApplied && (
        <div className="mt-2 rounded-lg border border-border bg-surface-2/50 p-3">
          <p className="text-sm">
            The source calls them{" "}
            <span className="font-medium">{honorificOffer.honorific}</span>, but
            their profile says {honorificOffer.current}.
          </p>
          <div className="mt-2.5 flex gap-2">
            <button
              type="button"
              onClick={onApplyHonorific}
              className="min-h-12 flex-1 rounded-lg bg-surface-2 px-3 text-sm font-semibold transition hover:brightness-125"
            >
              Use {honorificOffer.honorific}
            </button>
            <button
              type="button"
              onClick={onDismissHonorific}
              className="min-h-12 rounded-lg px-4 text-sm font-medium text-muted transition hover:text-text"
            >
              Keep {honorificOffer.current}
            </button>
          </div>
        </div>
      )}

      {honorificOffer && honorificApplied && (
        <p className="mt-2 text-xs text-muted">
          Now addressed as {honorificOffer.honorific}.
        </p>
      )}

      {reciterId === NEW_RECITER && (
        <>
          <input
            value={newReciter}
            onChange={(e) => setNewReciter(e.target.value)}
            placeholder="Reciter name"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            autoFocus
            className="mt-2 w-full rounded-lg border border-border bg-surface min-h-12 px-3 py-2 text-sm placeholder:text-muted focus:border-accent focus:outline-none"
          />
          {/* The account that posted it, offered as a tap rather than typed
              into the box. It used to be filled in, which is right when a
              reciter posts his own recitations and wrong for every clip
              account — and there it had to be selected and deleted on a phone
              keyboard before the real name could be typed. A tap costs the
              first case one touch and the second nothing. */}
          {newReciterDefault && !newReciter.trim() && (
            <button
              type="button"
              onClick={() => setNewReciter(newReciterDefault)}
              className="mt-2 flex min-h-12 w-full items-center rounded-lg border border-border px-3 text-left text-sm text-muted transition hover:text-text"
            >
              Use “{newReciterDefault}”, the account that posted it
            </button>
          )}
          {/* What this name is about to be filed under, since the title isn't
              part of the box above and is otherwise invisible until the
              profile exists. */}
          {newReciterHonorific && newReciter.trim() && (
            <p className="mt-1.5 text-xs text-muted">
              Will be added as {addressOf(newReciter, newReciterHonorific)}.
            </p>
          )}
        </>
      )}
    </Field>
  );
}

/** What a successful import/upload hands back, for the "view it" link below. */
type AddedTrack = { trackId: string; reciterId: string; multiple: boolean };

/**
 * There's no standalone track page, so "go see what I just added" means the
 * reciter's page, scrolled and briefly highlighted at that exact row — see
 * the `:target` rule in globals.css, which TrackList's row ids exist for.
 * A split produces several tracks at once, so there's no single row to land
 * on; the reciter page still shows all of them together.
 */
function ViewAddedTrackLink({ added }: { added: AddedTrack }) {
  return (
    <div className="flex items-center gap-2">
      {/* Check it before anything else: the one place the label and any cut
          can be heard and fixed. Not for a split, which made several. */}
      {!added.multiple && (
        <ReviewButton trackId={added.trackId} attention onSaved={() => {}} />
      )}
      <Link
      href={`/reciter/${added.reciterId}${added.multiple ? "" : `#track-${added.trackId}`}`}
      className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-border px-4 py-3 text-sm font-medium text-accent transition hover:bg-surface-2"
    >
      {added.multiple ? "View recitations" : "View recitation"}
      <ArrowRight size={16} />
    </Link>
    </div>
  );
}

function Banner({
  tone,
  children,
}: {
  tone: "error" | "success";
  children: React.ReactNode;
}) {
  return (
    <p
      role="status"
      className={`rounded-xl px-4 py-3 text-sm ${
        tone === "error"
          ? "bg-red-500/10 text-red-400"
          : "bg-accent/10 text-accent"
      }`}
    >
      {children}
    </p>
  );
}
