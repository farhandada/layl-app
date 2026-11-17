/**
 * The Review screen's map of a recording (lib/recording-map.ts).
 *
 * Pieces are printed as `start–end kind[✂] ayat`, so a failure shows the
 * whole recording as it would be drawn.
 */
import {
  buildRecordingMap,
  keptSeconds,
  moveEdge,
  segmentsFromPieces,
  type MapInput,
  type Piece,
} from "../lib/recording-map";
import type { AyahTiming } from "../lib/ayah-timeline";

const show = (pieces: Piece[]) =>
  pieces
    .map(
      (p) =>
        `${p.start.toFixed(1)}–${p.end.toFixed(1)} ${p.kind}${p.cut ? "✂" : ""}` +
        (p.ayahFrom ? ` ${p.ayahFrom}-${p.ayahTo}` : ""),
    )
    .join(" | ");

let fail = 0;
const check = (label: string, got: string, want: string) => {
  const ok = got === want;
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label}\n      ${got}${ok ? "" : `\n want ${want}`}`);
};

/** Ayat `from..to` evenly across [start, end), with a breath between each. */
function ayat(from: number, to: number, start: number, end: number): AyahTiming[] {
  const n = to - from + 1;
  const len = (end - start) / n;
  return Array.from({ length: n }, (_, i) => ({
    ayah: from + i,
    startSeconds: start + i * len,
    endSeconds: start + (i + 1) * len - 1,
    confidence: 1,
  }));
}
const base = (over: Partial<MapInput>): MapInput => ({
  durationSeconds: 100,
  timings: [],
  method: "forced",
  segments: [],
  ...over,
});

check(
  "never aligned: one piece, nothing suggested",
  show(buildRecordingMap(base({ timings: [], method: null }))),
  "0.0–100.0 surah",
);

check(
  "wall-to-wall recitation is one kept piece",
  show(buildRecordingMap(base({ timings: ayat(1, 10, 0, 100) }))),
  "0.0–100.0 surah 1-10",
);

check(
  "a short lead-in and tail join the recitation",
  show(buildRecordingMap(base({ timings: ayat(1, 10, 4, 97) }))),
  "0.0–100.0 surah 1-10",
);

check(
  "a 44s measured gap is offered ticked",
  show(
    buildRecordingMap(
      base({ durationSeconds: 200, timings: [...ayat(1, 5, 0, 80), ...ayat(6, 10, 124, 200)] }),
    ),
  ),
  "0.0–79.0 surah 1-5 | 79.0–124.0 other✂ | 124.0–200.0 surah 6-10",
);

check(
  "a 10s gap (an aameen, a long pause) is shown but not ticked",
  show(
    buildRecordingMap(
      base({ durationSeconds: 130, timings: [...ayat(1, 5, 0, 60), ...ayat(6, 10, 69, 130)] }),
    ),
  ),
  "0.0–59.0 surah 1-5 | 59.0–69.0 other | 69.0–130.0 surah 6-10",
);

check(
  "whisper-timed gaps are never ticked",
  show(
    buildRecordingMap(
      base({
        durationSeconds: 200,
        method: "whisper",
        timings: [...ayat(1, 5, 0, 80), ...ayat(6, 10, 124, 200)],
      }),
    ),
  ),
  "0.0–79.0 surah 1-5 | 79.0–124.0 other | 124.0–200.0 surah 6-10",
);

check(
  "a long untimed opening (talk before the recitation) is offered",
  show(buildRecordingMap(base({ durationSeconds: 160, timings: ayat(1, 5, 40, 160) }))),
  "0.0–40.0 other✂ | 40.0–160.0 surah 1-5",
);

// The real case. Ash-Shu'ara by Abdullah Abualnaja: forced timeline with
// ayat 1-48 ending 378.1 and 49 starting 422.1 (the Al-Fatihah between), and
// the import's own cut at 374.5-405.5 placed on measured pauses.
{
  const timings = [...ayat(1, 48, 0, 379.1), ...ayat(49, 104, 422.1, 799.5)];
  const pieces = buildRecordingMap({
    durationSeconds: 803.6,
    timings,
    method: "forced",
    segments: [
      { start: 0, end: 374.5, keep: true },
      { start: 374.5, end: 405.5, keep: false },
      { start: 405.5, end: 803.6, keep: true },
    ],
  });
  check(
    "Ash-Shu'ara: the saved cut keeps its edges; the rest of the gap is offered unticked",
    show(pieces),
    "0.0–374.5 surah 1-48 | 374.5–405.5 cut✂ | 405.5–422.1 other | 422.1–803.6 surah 49-104",
  );
  check(
    "saving it unchanged writes the same edit",
    JSON.stringify(segmentsFromPieces(pieces).filter((s) => !s.keep)),
    JSON.stringify([{ start: 374.5, end: 405.5, keep: false }]),
  );
  check("kept length", keptSeconds(pieces).toFixed(1), "772.6");
}

// And says which ayah it holds: a cut over recitation is the one the screen
// must not let pass quietly.
check(
  "a cut made by hand inside the recitation stays a cut, naming its ayah",
  show(
    buildRecordingMap(
      base({
        timings: ayat(1, 10, 0, 100),
        segments: [
          { start: 0, end: 40, keep: true },
          { start: 40, end: 50, keep: false },
          { start: 50, end: 100, keep: true },
        ],
      }),
    ),
  ),
  "0.0–40.0 surah 1-4 | 40.0–50.0 cut✂ 5-5 | 50.0–100.0 surah 6-10",
);

// A short saved cut right after an unticked gap stays a cut.
{
  const pieces = buildRecordingMap(
    base({
      durationSeconds: 200,
      timings: [...ayat(1, 5, 0, 80), ...ayat(6, 10, 91, 200)],
      segments: [
        { start: 0, end: 86, keep: true },
        { start: 86, end: 90, keep: false },
        { start: 90, end: 200, keep: true },
      ],
    }),
  );
  check("a 4s saved cut after a 10s gap is not folded away", String(pieces.some((p) => p.cut && p.end - p.start < 6)), "true");
}

// Fine-tuning an edge
{
  const pieces = buildRecordingMap(
    base({ durationSeconds: 200, timings: [...ayat(1, 5, 0, 80), ...ayat(6, 10, 124, 200)] }),
  );
  check("move the start of a cut a second earlier", show(moveEdge(pieces, 0, 78)),
    "0.0–78.0 surah 1-5 | 78.0–124.0 other✂ | 124.0–200.0 surah 6-10");
  check("an edge can't swallow a piece", show(moveEdge(pieces, 1, 500)),
    "0.0–79.0 surah 1-5 | 79.0–199.0 other✂ | 199.0–200.0 surah 6-10");
}

console.log(fail ? `\n${fail} failed` : "\nall passed");
process.exit(fail ? 1 : 0);
