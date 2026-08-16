# Working on this project

A personal Quran recitation streaming app — single admin, password-gated,
**used almost entirely on an iPhone**. [README.md](README.md) documents what the
features do and why; this file covers how to work on them.

## Standing constraints

These have been stated repeatedly. Don't re-litigate them.

- **Nothing may cost money.** No paid APIs, no hosted inference, no per-minute
  services. Everything runs locally: yt-dlp, ffmpeg, whisper.cpp, and a vendored
  Quran corpus. If a feature seems to need a paid service, find another way or
  say it can't be done.
- **A wrong label is worse than no label.** Low-confidence detection goes to the
  "Needs tagging" queue; it is never auto-applied. Same rule for reciter names,
  ayah ranges and honorifics — blank beats a confident guess.
- **No reciter *name* is inferred from video metadata.** That is exactly what put
  junk in the database originally. Honorifics are the one exception, added
  deliberately in Aug 2026: a title is taken when it sits directly in front of
  the name the source gave, since a caption writing "Sheikh Fulan" is stating how
  he's addressed rather than being guessed at. It is written only where a new
  reciter is created — never over an existing profile, which the import form
  offers as a tap instead. See `honorificInFrontOf` in `lib/honorifics.ts`.
- **Only Qur'an recitation goes in the library.** Everything else is refused at
  the door, by both the upload and the import route. Not a filter over what gets
  *labelled* — a gate over what gets *stored*.
- **Mobile first.** 48px minimum touch targets, bottom sheets rather than
  dropdowns or anchored menus, controls within thumb reach.

## Stack

Next 16 (App Router, Turbopack) · React 19 · Tailwind v4 · Prisma 7 + `@prisma/adapter-pg`
· local PostgreSQL 16 · TypeScript.

Auth is one `ADMIN_PASSWORD` (in `.env`) plus an HMAC cookie, checked in
`proxy.ts` — Next 16's replacement for `middleware.ts`.

### Prisma 7 gotchas

- v7 removed `datasourceUrl` and schema-level `url`. The connection lives in
  `prisma.config.ts` and reaches the client via the pg driver adapter
  (`lib/prisma.ts`).
- **`prisma migrate dev` fails here** — it's interactive and this environment
  isn't. Use:
  ```bash
  npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script 2>/dev/null > prisma/migrations/<timestamp>_<name>/migration.sql
  npx prisma migrate deploy && npx prisma generate
  ```
- **After any migration, fully restart the dev server** (`preview_stop` →
  `rm -rf .next` → `preview_start`). Turbopack HMR does not reload the
  regenerated Prisma client, and the errors it produces are misleading.

### Local binaries

`ffmpeg`, `yt-dlp`, `whisper-cli` (with `ggml-base.bin` in
`~/.cache/whisper-models/`). `psql` is at `/opt/homebrew/opt/postgresql@16/bin`
and is **not on PATH** — use the full path.

`ggml-small.bin` sits alongside the base model and is picked up automatically by
the recitation gate — only by the gate; detection still runs on base. It is
there because base mangles mujawwad past recognition and would turn away real
Abdul Basit recordings. Without it the gate falls back to base and keeps
working, just stricter than it should be.

## Architecture notes

- **`lib/storage.ts`** is the only thing that touches files. Local disk in dev,
  Cloudflare R2 in production, one env var apart. `storageKeyFor()` is the
  inverse of `publicUrl()`; use it rather than re-deriving keys.
- **Non-destructive audio editing.** `Track.editMap` holds `{start, end, keep}`
  segments as offsets in the *original*; `originalAudioUrl` keeps the untouched
  file; `audioUrl` is a render. **Every save re-derives from the original**, never
  from the previous render — that's what stops edits compounding. The pure model
  is `lib/edit-map.ts` (importable from the client); `lib/audio-edit.ts` spawns
  ffmpeg and is server-only.
- **A piece leaves an edit through `excludeWhere`, and only there.** The delete
  button and the Fatihah suggestion both go through it, so "excluded" has one
  definition and one shape in `editMap`. Excluding is not destructive — the
  boundary stays with `keep: false`, which is what lets a save re-derive from
  the original.
- **The trim editor's timeline is collapsed, the data is not.** `toEditedTime`
  and `toOriginalTime` map between the two. Everything stored, played or cut
  stays in original offsets; only the drawing is in edited ones. `WaveLayout`'s
  `toX`/`toTime` deliberately take and return **original** seconds and collapse
  inside, so callers never hold an edited offset — that asymmetry is what keeps
  the playhead on the waveform, and it's the thing to preserve when changing
  either file. `pnpm test:edit-map` covers the round trip.
- **All audio cuts use `-c copy`.** Never re-encode: this is an archive.
- **Waveform peaks are computed server-side** (`lib/audio-peaks.ts`). Decoding a
  37-minute recitation in the browser is ~800 MB as Float32 and will crash mobile
  Safari. The waveform is hand-drawn on a canvas so zoom, scroll and overlays stay
  pixel-aligned — and, since the strip collapses, so the bars can be drawn on one
  grid across a cut rather than laid out range by range, which leaves a seam.
- **Volume is levelled at playback, never baked into the file.** `Track.loudnessLufs`
  holds a measured figure (`lib/audio-loudness.ts`, ffmpeg `loudnorm`); the player
  turns it into a volume via `playbackVolumeFor` in `lib/loudness.ts`. Applying gain
  to a file would mean re-encoding it, which the `-c copy` rule above rules out —
  and this way the mp3quran streams get levelled too, and the target can change
  without reprocessing. **Null loudness must mean "play it as it is"**, not a guessed
  level, since most of the library is still unmeasured. Backfill with
  `pnpm loudness:measure`.
- **Nothing may route the `<audio>` element through Web Audio.** This is the one
  rule that outranks levelling quality. iOS suspends an AudioContext the moment
  Safari is backgrounded or the phone locks, and an element routed through a
  suspended context is silent — so a gain node costs background playback entirely,
  on the platform this app is almost only used from. The consequence is that
  levelling can attenuate and never lift (`HTMLMediaElement.volume` is capped at 1),
  which is why `playbackGainDb` clamps at 0: loud downloads come down toward the
  target, quiet phone captures stay quiet. Same direction as Spotify. It also means
  the element needs no `crossOrigin` — nothing reads its samples, and requiring CORS
  would only break hosts that don't send the header.
- **Deleting a track prunes its reciter** if that was their last one
  (`lib/reciter-cleanup.ts`). Hard delete — these profiles are auto-created.
- **Nothing but recitation is accepted, and the check is server-side.**
  `lib/recitation-check.ts` scores what fraction of a transcript's *distinct*
  word pairs are Qur'anic; `verifyRecitation` in `lib/detect-audio.ts` samples
  three 60-second windows from across the recording and asks it. Both the
  upload and the import route gate on it, and `/api/admin/detect` calls **the
  same function** so the form can't grey out a recording the server would take,
  or vice versa. The passage matchers cannot do this job — `detectAyahRange`
  scores how completely a matched *ayah* was quoted, so a few coincidental words
  score 1.000 and a MrBeast video came back as Surah Yusuf. Distinct pairs
  because whisper loops on non-speech; fuzzy pairs because it mangles mujawwad.
  Read the threshold comment before touching the number.
- **A refused upload must cost nothing but the refusal.** Both routes check the
  audio *before* resolving the reciter, because resolving upserts one by name —
  checking afterwards left an orphan reciter behind every rejection, invisible
  to the pruning above since no track was ever created.

## Conventions

- **Comments explain *why*, not *what*.** Most valuable on the non-obvious
  decisions: a tuned threshold, a rejected alternative, a workaround. Several
  constants in this codebase carry the measurements that produced them — keep
  that up.
- **Reuse before adding.** Check for an existing helper first; several bugs here
  came from parallel implementations of the same idea.
- **`react-hooks/set-state-in-effect` is an error, not a warning.** Don't call
  `setState` synchronously in an effect body. Use `.then()` callbacks (the rule
  can't see through `await`), derive values instead of mirroring props into
  state, and set flags in event handlers where they belong.
- **Five files have pre-existing lint errors** — `admin-client`,
  `now-playing-sheet`, `player-provider`, `search-client`, `track-list`. Not
  yours; don't be alarmed, and don't fix them as a side quest.

## Testing discipline

- **Never test destructively against the real library.** Copy an audio file,
  insert a throwaway `Track` with `sourceUrl` like `https://example.test/…`, test
  against that, then delete it and its files. Confirm afterwards that files on
  disk match rows in the database — a mismatch means something leaked.
- **Prove it, don't assert it.** For audio: compare `volumedetect` mean/max
  fingerprints at exact offsets, with a deliberately wrong offset as a control,
  and check duration arithmetic. For detection: sweep the threshold and show
  where it flips.
- **React batches within one JS execution.** When driving the UI through
  `javascript_tool`, dispatch an event in one call and read the DOM in the *next*
  — reads in the same call see stale DOM and will look like a bug.
- **Multi-tap gestures need real timing, and batching *hides* their bugs.** Two
  taps dispatched in one execution batch into a single commit, so a handler
  reading `segments` from the render closure still sees the pre-first-tap value
  and can silently paper over the first tap's effect. Fire tap one, then tap two
  from a `setTimeout` inside the double-tap window (~150ms), so React commits in
  between exactly as it does on a phone. Double-tap-to-split passed for weeks
  under same-execution dispatch while discarding the whole recitation on a real
  iPhone. Same rule for any second event that is meant to amend the first.
- **Prefer functional `setState` for anything a gesture can fire twice.** The
  bug above was a stale closure feeding `splitAt`.
- **React `onBlur` listens for `focusout`**, not `blur`, which doesn't bubble.
- Run `npx tsc --noEmit`, `npx eslint <files>` and `pnpm build` before saying
  something is done.
- **`pnpm test:recitation <dir>` covers the Qur'an-only gate.** Point it at a
  directory of audio named `P_*` (recitation) and `N_*` (not); it runs the real
  `verifyRecitation` over each and exits non-zero on a misclassification,
  printing every score so the margin is visible. The negatives that matter are
  the near misses — an Arabic lecture quoting hadith, a nasheed — not another
  English video. Re-run it before changing `MIN_RECITATION_COVERAGE`.
- **`pnpm test:parse-title` covers the title parser.** Positives and, more
  importantly, the near misses: a title states a surah far more often than it
  states a range, so the rules that read a bare "1-6" as ayat are the ones that
  can invent a label. Every case carries why it's there. Re-run it before
  loosening anything in `lib/parse-title.ts` — and add the case that tempted you.
- **`pnpm test:edit-map` covers `lib/edit-map.ts`** — every v1 record shape plus
  the v2 segments model and its guards, exiting non-zero on failure. It is the
  cheapest way to know a change to the edit model didn't break back-compat with
  edits already in the database. Run it after touching that file.

## How the user works

Prefers being asked about genuine forks rather than guessed at, wants the
reasoning behind a recommendation, and expects claims backed by evidence. Ship
milestones and check in between them rather than delivering everything at once.
