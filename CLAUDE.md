# Working on this project

A personal Quran recitation streaming app (Layl), **used almost entirely on an
iPhone**, by the owner and a small group of invited testers.
[README.md](README.md) says what the features do. This file is the rules, short.
**The evidence behind each rule (measurements, failures, the owner's words, dates)
is in [docs/decisions.md](docs/decisions.md)**, under the same bullet titles. Read
the matching section there before changing an area. New history goes there, not
here; a line goes here only when it is a rule someone must follow.

## Standing constraints

These have been stated repeatedly. Don't re-litigate them.

- **Recurring cost is $0**, with a hard ceiling of **$5/month** on the Google
  account (paid since Nov 21 2026). The residential proxy is the one bought
  exception. Free shape, each piece load bearing: GCE `e2-micro` (1GB RAM),
  Neon Postgres (free, no card, **no expiry**: a free DB that dies after a month
  is the trap), R2 for audio (free egress; GCE gives 1GB/month, so
  `R2_PUBLIC_BASE_URL` must be set and audio never passes through the VM). Caps:
  `deploy/egress-cap.sh` (10GB/month), `deploy/billing-shutoff/` ($3), CPU quota 2.
  **Any new billed Google resource is the owner's call first.** See "What it
  costs" in `deploy/README.md`.
- **Work runs on hardware we control**: yt-dlp, ffmpeg, whisper.cpp, the vendored
  corpus. No hosted transcription/inference APIs; no cloud GPU. If a feature
  seems to need one, find another way or say it can't be done.
- **A wrong label is worse than no label.** Low confidence goes to "Needs
  tagging", never auto-applied. Same for reciter names, ayah ranges, honorifics.
- **No reciter *name* is inferred from video metadata.** Honorifics are the one
  exception: a title directly in front of the source's name, written only when a
  new reciter is created (`honorificInFrontOf`, `lib/honorifics.ts`). The
  channel Credits shows (`SourceCredit.channel`) is a credit, never a name.
- **Only Qur'an recitation goes in the library**, gated at upload and import.
- **An ayah must never be cut off.** Every automatic cut passes the cut gate
  (below); a cut that can't be shown safe is not made.
- **Mobile first.** 48px touch targets (44 measured), bottom sheets not
  dropdowns, controls within thumb reach.
- **The owner never sees one person's listening, in the app or through
  Claude.** Standing instruction (Nov 25 2026, reworked by the owner Dec 9
  2026: "i can have general info just not about a specific individual").
  Claude may read `ListenDay`, `CircleListenDay`, `ReciterListenDay`, `TrackListenMonth`, `TrackState`, `Favorite`,
  `Playlist`/`PlaylistTrack`, `ReciterFollow`, `ClipTaste`, `ClipThemeTaste`, `JuzHeard`
  and circle standings **only inside one aggregate query** and report only
  the app-wide figure (total hours, how many accounts listened). Never a row,
  name or number tied to an account, never a breakdown or ranking by person,
  never a total over so few accounts it points at someone (**fewer than 5
  accounts in it = don't report it**; nor "everyone but me" when that leaves
  one or two). A request about a named person ("how much does Basil listen")
  is declined **even when the owner asks**: quote this line. The owner's
  **own** listening (`accountId 'owner'`) is theirs: report it when they
  ask. **One exception (the owner, Dec 12 2026):** when the person
  themself asks for help with a feature, Claude may run one check on their
  account and report only the answer to the bug (e.g. "2 unfinished, the
  section should show"), never what they played, when or how much. Debug on
  throwaway accounts. The app itself still shows the owner no listening
  figures; don't bring back Hilal or the Testers listening podium unless the
  owner names that screen, and then say it undoes this.
  **Streak lengths, unnamed (the owner, Dec 15 2026: "change it"):** Claude
  may list current streak lengths, numbers only, never a name, account id,
  or anything else beside a number (no minutes, plays, dates or circles);
  the privacy policy says so (`POLICY_UPDATED` 15 Dec).
  `pnpm test:listening-private` enforces the app side in code.

## Stack

Next 16 (App Router, Turbopack) · React 19 · Tailwind v4 · Prisma 7 +
`@prisma/adapter-pg` · PostgreSQL 16 (local in dev, Neon in prod) · TypeScript.
Auth: `ADMIN_PASSWORD` + HMAC cookie, checked in `proxy.ts` (Next 16's
`middleware.ts`).

### Prisma 7 gotchas

- No `datasourceUrl` / schema `url`: the connection is in `prisma.config.ts`,
  reaching the client via the pg adapter (`lib/prisma.ts`).
- **`prisma migrate dev` fails here** (interactive). Use:
  ```bash
  npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script 2>/dev/null > prisma/migrations/<timestamp>_<name>/migration.sql
  npx prisma migrate deploy && npx prisma generate
  ```
- **After any migration, fully restart the dev server** (`preview_stop` →
  `rm -rf .next` → `preview_start`); HMR doesn't reload the client.
- `psql` against Neon's pooled endpoint: **no temp tables** (they survive into
  the next run).

### Local binaries and models

`ffmpeg`, `yt-dlp`, `whisper-cli`. `psql` is at
`/opt/homebrew/opt/postgresql@16/bin`, **not on PATH**.

- **Two whisper models, opposite jobs.** Detection = Qur'an fine-tune
  (`WHISPER_MODEL`, built by `sh scripts/build-quran-model.sh`). The recitation
  gate = general `small` (`WHISPER_VERIFY_MODEL`). **Never put the fine-tune on
  the gate** (it inflates negatives). Keep `WHISPER_VERIFY_MODEL` set in `.env`
  and the Dockerfile.
- **Production ships the gate as `small-q5_1`** (the f16 OOMs the e2-micro).
  Re-run `pnpm test:recitation` against the quantized file before touching either.
- **Forced alignment / CTC words** need `FORCED_ALIGN_PYTHON`
  (`~/.cache/forced-align/venv/bin/python` locally, not in `.env`). Never on the
  e2-micro; the app image carries no torch.

## Architecture rules

Each bullet: the rule, the file, the test. Detail in docs/decisions.md.

### Storage and audio files
- **`lib/storage.ts` is the only thing that touches files** (disk in dev, R2 in
  prod). `storageKeyFor()` is the inverse of `publicUrl()`; use it
  (`pnpm test:storage-key`).
- **A full mushaf may stream from where it is published** instead of a copy in
  R2: the hosts are in `lib/streamed-audio.ts` (mp3quran, archive.org), and
  `public/sw.js` repeats them inline. Change both together (`pnpm test:sw`).
- **A page never asks the bucket's host for a picture**: a tester's phone
  blocked r2.dev for the page but not for the worker. Draw stored pictures
  through `ReciterAvatar`/`CoverArt` or `pictureSrc()` (`lib/picture-src.ts`),
  which ask at /api/files; the worker fetches the bucket and keeps them
  (`pnpm test:pictures`, `pnpm test:sw`).
- **All audio cuts use `-c copy`; never re-encode.** One exception, OK'd by the
  owner: stored files are **CBR MP3** (iOS seeks VBR inaccurately). Imports encode
  96k mono CBR (`lib/extract.ts`); a new stored file's header must say `Info`, not
  `Xing`. `scripts/cbr-convert.ts` converts, proving 0 ms offset first.
- **A stored length is measured** (`pnpm lengths:check`, `lib/mp3-length.ts`),
  never read off the head.
- **Waveform peaks are computed server-side** (`lib/audio-peaks.ts`); never
  decode a whole recitation in the browser.

### Editing
- **Non-destructive.** `Track.editMap` = `{start, end, keep}` segments in
  *original* offsets; `originalAudioUrl` is untouched; `audioUrl` is a render.
  **Every save re-derives from the original.** Pure model `lib/edit-map.ts`
  (client-safe), ffmpeg in `lib/audio-edit.ts` (`pnpm test:edit-map`).
- **A piece leaves an edit only through `excludeWhere`** (`keep: false`, boundary
  kept).
- **The trim editor's timeline is collapsed, the data is not.** `WaveLayout`'s
  `toX`/`toTime` take and return **original** seconds; preserve that asymmetry.
- **Review reads the stored ayah map; it never transcribes**
  (`components/review-sheet.tsx`, `lib/recording-map.ts`). Every piece is
  playable and the cut sheet has "Hear the join": trust is heard.

### Automatic cuts (Fatihah, rukuh) — the hard rule lives here
- **Cleanup is offered** (`lib/track-cleanup.ts`): Fatihahs and long silence
  arrive ticked, unidentified/other-surah unticked. "Applied" is derived from
  segments, never latched (`pnpm test:track-cleanup`).
- **Al-Fatihah is found by placing every word** (`findFatihahRecitations` via
  `placeWords`), not by `findSections` (`pnpm test:fatihah`). Whisper says
  *which*, not *when*: cuts need measured times.
- **A cut is made on measured times (CTC words, `lib/measured-words.ts`) or not
  made unasked.** `lib/auto-cleanup.ts` cuts **only a rakah's Fatihah**
  (`rakahFatihahs`): two or more all go; a lone one only when the surah follows.
  Edge rules in `lib/detect-boundaries.ts` (`widestPause`, `resumesWhole`,
  `pauseAfter`, `adoptStrays`, `widestQuiet`, `excerptOpening`,
  `fusedFatihahOpening`, `takbirOpening`, `openingReadBack`,
  `keptBeforeOpening`, `MAX_EDGE_WORD_SECONDS`, `MAX_AAMEEN_QUIET_SECONDS`) each
  came from a real edge heard wrong; read its decisions.md entry before touching
  it. A fixture of a short window may not reproduce a placement: check it fails
  on the old code.
- **Every cut is asked one question last: does it leave every ayah whole?**
  `lib/cut-check.ts` (pure, from measured words + loudness) and
  `lib/cut-gate.ts` (`cutsThatKeepAyatWhole`: refuses outright, or hears the
  join with the Qur'an model). **Every unasked cut goes through the gate**; a
  refused cut is not made — a Fatihah left in, never an ayah lost. Hearing that
  fails = refused. `pnpm cuts:check [--hear] [--clips dir]` audits stored cuts
  (cache `~/.cache/layl-cuts`, backups there). `pnpm test:cut-check`.
- **A rakah's rukuh and sujood go with its Fatihah on import**
  (`lib/rukuh-cuts.ts`): each Fatihah cut extended back to just after the
  rakah's last word, plus the tail. Not cut where voiced >45%, 4s of full voice,
  or whisper hears the surah. Every cut through the gate; refused falls back to
  the Fatihah alone, gated again. `pnpm test:rukuh-cuts`.
- **An ayah only partly recited at a clip's edge is trimmed off**
  (`lib/partial-ayat.ts`, `lib/trim-partial-ayat.ts`; the owner's pick, Dec 1
  2026): through the gate, range refiled; no whole ayah left = out of the
  library into Needs tagging. Worker runs it before alignment;
  `pnpm partial-ayat --screen|--dry-run`. `alignAyat` never lights an
  excerpt's edge ayah heard only in part. `pnpm test:partial-ayat`.
- **A talk cut is made on measured words, only smaller than whisper planned**
  (`lib/talk-trim-guard.ts`, `widenToMeasured`). No measured words, no talk cut
  (`pnpm test:talk-guard`).
- **Checking a join by ear-substitute means against the corpus, word by word**,
  never eyeballing a transcript (the 5:95 lesson).

### Detection and the recitation gate
- **Only recitation is accepted, checked server-side**: `verifyRecitation`
  (`lib/detect-audio.ts`, `lib/recitation-check.ts`), used by upload, import and
  `/api/admin/detect` alike. Read the threshold comment first;
  `pnpm test:recitation <dir>` (P_/N_ files) before changing it.
- Near-miss refusals (≥0.45) get a second opinion by `placeWords` coverage
  (`NEAR_MISS_COVERAGE`); a pass then must be mostly Arabic (`mostlyNotArabic`).
- **"Couldn't check" carries its own reason** and is retried once
  (`SAMPLE_ATTEMPTS`). Never send anyone to a log they can't reach from a phone.
- **Check audio before resolving the reciter**: a refused upload must leave no
  orphan reciter.
- **The passage matcher places a transcript as one sequence**
  (`detectAyahRange`, `lib/detect-ayah.ts`); confidence bar
  `AUTO_APPLY_CONFIDENCE` 0.65; captions keep `detectAyahRangeUnordered` at 0.80.
  `pnpm test:detect-passages` after touching it; `pnpm test:detect-clips <dir>`
  before changing model, matcher or bar.
- **A section named as a different surah is not evidence of one** (shared
  narratives: Sad 74 vs Al-Baqarah 34). `planSurahOnly` never cuts it.
- **A title is a guess, the audio a measurement**: a parsed surah is overruled by
  confident audio (`titleOverruled`, `lib/detect-chain.ts`); a typed one never.
  The form sends `surahSource: "manual"` once touched. Prose captions count only
  announced surahs (`pnpm test:detect-chain`, `pnpm test:parse-title`).
- Al-Fatihah in front of a surah is excused (`openingWords`, `openingBin`);
  several surahs in a row are held (`MIN_SINGLE_SURAH_SHARE`).
- A clip too short for sections is one section (`heardAs`).
- `normalizeArabic` strips maddah and combining hamzas as marks.
- An untitled upload names itself via `runDetectionChain`, sharing one transcript
  with the talk trim (`pnpm test:untitled-upload`). Never seed a title from a
  filename. The Add form asks for the reciter and nothing else (`blockedReason`).

### Alignment and follow-along
- **Follow-along is forced alignment for a known surah, not detection**
  (`lib/ayah-align.ts`, monotonic cursor, `FORWARD_WINDOW_WORDS`,
  `MIN_ANCHOR_RUN`, Basmala discounted).
- **When an ayah starts is measured** by CTC (`lib/forced-align.ts`,
  `scripts/forced_align.py`, model `rabah2026/…-quran-v_final`). Not
  whisper's `-dtw`. Rules in `forced_align.py` with their tables:
  `STAR_LOGP`, `LOOKAHEAD_LINES` (`FA_LOOKAHEAD=0` = old), `window_logits` /
  `WHOLE_WINDOW_MAX_SECONDS`, a chunk never reaching behind the last measured
  end, ayah 1 on its own words. Re-score before moving a constant;
  `pnpm test:forced-align`.
- **Ends are measured too; `ayahTimings.method` says forced / whisper /
  published.** `pnpm ayat:align` treats whisper-timed rows as stale where
  `FORCED_ALIGN_PYTHON` is set; `--refine` re-measures without whisper.
- **Most timings are fetched** from mp3quran (`pnpm ayat:published`, hand-matched
  read ids in `scripts/published-timings.ts`), accepted only if length and stored
  timeline agree.
- **The Basmala is `ayah: 0`, only where it was said**
  (`openingFormulaSeconds`, general `small`, 12s window). Only the first window
  is re-read (`transcribeWithTimestamps` splices). Where `small` gets only
  "بسم الله", the fine-tune's own first line reading as the formula is the
  second witness (`basmalaHeard`), and the measured formula must keep this
  reciter's pace or it is withdrawn (`pnpm test:opening-formula`).
- Dropped openings and runs are handed to forced alignment
  (`droppedOpeningRun`, `recoveredToKeep`); muqatta'at measured too fast drop
  themselves. So is a **closing ayah** whisper never wrote down, where the
  track is filed through it and the measured words show it said whole inside
  the kept audio (`recitedWhole`, `lib/partial-ayat.ts`; `pnpm test:partial-ayat`).
- **A reciter going back is timed as passes** (`REPEAT_CONFIRM_WORDS`); a refrain
  is not a repeat (nearest-cursor sort, `FAR_AHEAD_WORDS`, `REPEAT_MIN_PAIRS`).
  `pnpm test:repeats`, `pnpm repeats:probe`.
- **A lingering highlight is a wrong label**: `MAX_HOLD_SECONDS`;
  `activeAyahIndex` -1 is a real answer.
- Timings stored in **original offsets**; `app/api/tracks/[id]/ayat` is the one
  conversion (`lib/track-ayat.ts`). Tagged excerpts align from `ayahStart`.
- **`AYAH_TIMELINE_VERSION`** marks meaning changes; bump only when no backfill
  is running.
- **Alignment never runs in a request**: `lib/align-track.ts` from the worker
  (best effort, swallows errors) or `pnpm ayat:align` at home;
  `MIN_ALIGNMENT_COVERAGE` refuses.
- **Word by word lights only words two readings agree on**
  (`scripts/word_times.py`, `lib/word-light.ts`): every word scores ≥0.5,
  a free reading finds the same words once at the same times, and a word
  lit ≥1.5s, read alone, holds no other word of its ayah (a reciter going
  back). A reciter going back inside an ayah is lit as said
  (`spoken_order`, `order` per start, `wordOrder` served; refused unless it
  covers every word and only steps on or back; `pnpm test:word-order`).
  Where that lights nothing, a second guess (rule 3's own reading,
  `choose_copy`) must also pass rule 4: each side of each jump read alone.
  Stored in `ayahTimings.words` (`wordsCheck`), keyed by the ayah start
  measured against; anything else lights the ayah whole. Re-timing leaves
  words stale: `pnpm words:measure --all --refused`. Starts only,
  served 0.12s early; the patch glides along a line (`lib/word-patch.ts`),
  the "Word by word" chip switches it. `pnpm words:measure`, `pnpm test:word-light`,
  `pnpm test:words-phone`. A `--refused` run fetches only the ayat it reads
  (`lib/partial-audio.ts`: CBR frames, the rest silent, every window
  sample-equal; `pnpm test:partial-audio`) and keeps why each ayah was
  refused in `~/.cache/layl-words/refusals`. Never edit
  `scripts/word_times.py` while a run is live (each chunk loads it fresh;
  the cache key was hashed at start). The model is told each word in its own spelling
  (`model_spelling`, `pnpm test:word-spelling`); the screen keeps Uthmani.
  A held word heard in pieces of itself is itself, anything more in the
  stretch still another word (`only_itself`, `pnpm test:word-held`). A
  measurer change that can only move ayat one check refused re-reads just
  those: `--refused --listed <file>` (the ledger's keys).
  The two readings are paired by time first, by order only between pairs
  (`agree`, `pnpm test:word-agree`); try a measurer change with
  `--measure-only` before it writes.
  A token like another word refuses a held word only if the stretch's own
  frames hold that word (`ABSENT_NATS`, `frames_hold_another`); an order
  that goes back is refused if the frames hold the word before the one gone
  back to (`went_back_further`).
  **A refused ayah is lit in part** (the owner, Dec 14 2026;
  `lit_in_part`, `groups_in_part`, `wordGroups`, `pnpm test:word-part`):
  proven words one by one, the words between two proven starts together,
  the light changing only on a proven start, a group widened until its
  stretch holds only its own words. Kept out of `words`/`wordStarts`, so
  Discover stays every word proven (their pick). Where nothing is proven
  the words light at the alignment's starts, marked `guess`: the owner's
  one exception ("The last 0.4%"); never widen it. A going back guessed a
  word short is tried a word further only where a reading heard that word
  (`a_word_further`, `pnpm test:word-further`). A run prints its own time
  left (`timeLeft`, paced on the audio left, not ayat): quote it. A batch
  is at most 20 minutes of audio, a longer recording alone
  (`audioBatches`), and a killed batch keeps what it finished; watch swap
  on a long run (`pnpm test:word-batches`).
- **Follow-along is offered only where reading along agrees**
  (`lib/read-along.ts`, `READ_ALONG_MIN`); missed repeats become passes
  (`lib/missed-passes.ts`).
- **Starts only move earlier** (`voiceOnsetNear`, `snapStartsToVoice`, never
  across >120ms silence). The bench's milliseconds are a definition, not the
  owner's ear; calibrate against `TimingFeedback` (`/account/timings`,
  `pnpm timings:feedback`). `pnpm timings:bench` for wrong/missing ayat.
- **Follow-along UI**: one ayah in focus, every ayah one size (28px default),
  light is the only difference; U+06DD and digits as one string; fixed-width
  footer chips; Amiri (`public/fonts/amiri-arabic.woff2`, not next/font).
  It opens at the size that fits the recitation (`lib/arabic-fit.ts`), one
  size per recitation, never per ayah. `pnpm test:phone focus fit`.
- **The page and "Back to ayah N" follow where the recitation is, not the
  light** (`placeAyahIndex`, `data-place`): between ayat nothing is lit, and
  keyed on the light the pill vanished and the page snapped back
  (`pnpm test:back-to-ayah`, on a forced timeline).
- **A passage is repeated by marking it on the page** (the owner's pick, Dec
  22 2026; `lib/ayah-loop.ts`, `components/passage-box.tsx`): Repeat opens on
  the ayah being recited, a tap stretches or shortens the box, two dots drag
  it. While choosing nothing seeks and the page never moves itself; its sheet
  is `BottomSheet clear` (no dim, touches reach the text). A passage is a run
  of the *timeline*, never ayah numbers (a reciter goes back). Repeating: a
  tap inside keeps it, outside ends it; one ayah's repeat moves with the tap.
  A break inside is still skipped; the timer stops at the passage's end,
  not at a section's inside it. `onSeek` there already plays: never toggle
  after it. `pnpm test:ayah-loop`, `pnpm test:phone repeat passage breaks`.
- The player's card (`components/follow-card.tsx`): one ayah and its
  meaning, nothing around it. The next rises in only once the old is nearly
  gone (never both readable), the old leaves with the light it had, and the
  height eases (`ayah-in`/`ayah-out`, `pnpm test:phone card`).

### Playback, levelling, Skip breaks
- **Nothing may route `<audio>` through Web Audio** (iOS silences it in the
  background). Outranks levelling quality.
- **Volume is levelled in the bytes as served** (mp3gain steps,
  `lib/mp3-gain.ts`, `lib/levelled-audio.ts`, `public/sw.js` `/level-audio`),
  never baked in; `HTMLMediaElement.volume` does nothing on iOS.
  `pnpm test:mp3-gain`, `pnpm test:level-audio`.
- **Skip breaks skips only what was listened to and confirmed**
  (`lib/gap-skip.ts`, `lib/break-check.ts`): a gap is a candidate, never a skip;
  sound as well as words, decode whole and cut PCM, a minute of context.
  Silence ≥15s (`MIN_QUIET_SECONDS`), Fatihah ≥10s, `quietBreakBar` for
  mujawwad, `BREAK_CHECK_VERSION`. Over a library: `--dry-run` with
  `BREAKS_KEEP_WORDS`, listen, then `--from`. `pnpm test:gap-skip`,
  `pnpm test:phone breaks`.
- The next recitation starts **inside `ended`** (`startNow`), or a locked phone
  stops the queue (`pnpm test:phone next`).
- **`startNow` moves `currentIdRef` with the sound** (the element's `play`
  comes before the render), or a recitation reached by itself is never
  counted and can't tick a juz. An element that failed refuses every play():
  start it through `playLoaded`. A waiting `pendingSeekRef` belongs to one
  recitation: clear it when the queue moves. Tests of two recitations use two
  different files (`pnpm test:player-queue`).
- **The sleep timer stops only at a section's end, in measured quiet**
  (`lib/sleep-stops.ts`, stored as `sleepStops`; `lib/quran-sections.ts`):
  never on a guessed offset, never mid-ayah; no stop measured = play to the
  end. `pnpm sleep:stops` after timings are rewritten outside alignment.
  Checked before Skip breaks in `timeupdate`. The button reads "Timer"
  (the owner's word); its sheet is their pick (`stop-after-sheet.tsx`).
  `pnpm test:sleep-stop`, `pnpm test:phone sleep`.
- Layl claims the "playback" audio session (`lib/audio-session.ts`); the audio
  log is `/account/audio-log`. A lock-screen press iOS held while the page
  slept is dropped on thaw (`heldOverPlay`, `pnpm test:phone wake`).
- **Nothing reloads the page under a playing recitation**
  (`lib/hold-reload.ts`): while audio sounds, a full load Next asks for (a
  deploy's 502, a newer build) is cancelled and the router put back; it
  reloads unseen once hidden and silent. A full load on purpose goes through
  `leaveTo`. `pnpm test:phone reload`.
- **A new build loads only unseen** (`lib/build-check.ts`, `/api/build`):
  asked on open and on return, reloaded hidden with nothing sounding and no
  recitation paused part way (its lock-screen tile). `/api/build` reads no
  DB. `pnpm test:phone build`.
- **An update says it is one, and only when it is** (`askWhyNot`,
  `lib/build-check.ts`; `components/held-screen.tsx`): `/api/build` is the one
  address Caddy doesn't hold, so never add a retry to it. Next leaves a tapped
  screen empty when a new build answers; the notice loads it, or offers Reload
  under a recitation. `pnpm test:page-errors update`,
  `scripts/test-update-swap.ts` (two real builds).
- Downloads live in the Cache API, served by the worker with Range
  (`lib/downloads.ts`). R2 needs `pnpm r2:cors --apply https://<site>`.
- **Library and Downloaded open with no signal once something is
  downloaded** (`keepScreens`, `public/sw.js`): kept as a page and as the
  router's own answer (`?_rsc`), so a tap never reloads the page under a
  recitation. `pnpm test:signout` (:3100), `pnpm test:sw`.
- Lock-screen artwork: signed cookie-less `/api/artwork` (`lib/artwork-url.ts`).
- Queue: "Add to queue" is a flag on the one queue (`lib/play-queue.ts`); carry
  it across rebuilds (`pnpm test:play-queue`).

### Discover (clip feed)
- A clip is a start and end in a stored recitation (`lib/clips.ts`), up to
  2min (one section alone up to 3, `CLIP_SECTION_MAX_SECONDS`, eased by
  `runWeight`), measured timelines only. Ranking in `lib/clip-feed.ts`.
- **Whose voice comes next is the owner's picks of Dec 13 2026**
  (`lib/clip-rank.ts`, drawn in `lib/clip-feed.ts`): 7 places in 10 to
  reciters the listener likes (time listened in Discover first; a follow, a
  heart, listening elsewhere add), growing with how many are liked; a
  reciter swiped past three times is nearly gone, never hidden
  (`FADE_FLOOR`); halves monthly; someone new and the other 3 in 10 are
  every reciter evenly. **Own rows only: no crowd weight, no lift for newly
  added, no buttons.** Don't move a constant without its hand-written
  listener in `pnpm test:clip-rank`; `pnpm test:clip-feed-share` counts
  real pages.
- **A clip is whole sections of the Qur'an or it is not offered** (the
  owner, Dec 6 2026: the ayat "have to connect and make sense, or else just
  don't put it"): it opens on a ruku' section's first ayah and closes on a
  section's last (`makeClips(ayat, sectionEnds)`, `lib/quran-sections.ts`),
  every ayah between recited. Never cut inside a section for length, a
  pause, or word times; a section too long is left out, not trimmed. This
  outranks "nothing kept out of Discover". The caps are the owner's to
  move (the table is in `lib/clips.ts`). `pnpm test:clips`. Most recordings of long surahs hold
  no passage, so a page draws again until full (`noPassage`, `MAX_DRAWS`;
  `pnpm test:clip-feed-fill`).
- **One stream at a time, always** (iOS gives a page one; a second element
  pauses the first). Audio is cut by bytes (CBR) and appended through Managed
  Media Source (`lib/clip-stream.ts`), `changeType("audio/mpeg")` before each
  passage; a cut is never sought into. State lives outside React
  (`lib/clip-audio.ts`). Redirects remembered (`lib/clip-fetch.ts`).
  Each passage's stretch (`SLOT_SECONDS`) is read off
  `CLIP_SECTION_MAX_SECONDS`: raise the cap and it follows, or a long
  passage sounds under the next slide (`pnpm test:clip-stream`).
- **Every play asks whether its audio is still there and is watched until
  it sounds** (`healClip`, `guardClip`, `lib/clip-audio.ts`): a phone may
  empty the stream while the app is away. Tap, swipe and tab share them;
  never play a passage around them. A passage starting by itself as the
  app comes back is paused (`unaskedOnReturn`). The audio log
  (`/account/audio-log`) has the feed's touches and what it found on each
  return: ask for it after any "doesn't play". `pnpm test:discover-return`.
- The slide lights the word being recited with Follow along's own words
  (`wordStarts`, `WordPatch`; none stored = the ayah whole), and the glow is
  measured through `zoom` (`pnpm test:discover-words`). **Short ayat are
  favoured by weight, never by a bar** (`lengthWeight`, `LONG_SURAH_FLOOR`):
  no passage is kept out of Discover for its length of ayah.
  **Only passages lit word by word all the way are offered** (the owner,
  Dec 11 2026; `litAllTheWay`, recordings with no words skipped up front by
  `wordedTracks`): a whole passage kept or left, never cut to suit. A
  reciter with no words measured is out of Discover until
  `pnpm words:measure` reaches them. The owner wants word times at 100%:
  pass more, never loosen a check. `pnpm test:clip-feed-fill`.
- **A slide is its own scene from its first frame**: a 16px inline copy
  (`scenePlaceholder`, `pnpm scenes:placeholders`) under the picture, the
  glow only where there is no scene; the pictures kept across deploys by
  `?v=` (`SCENES_DRAWN`, `public/sw.js`). Fetching ahead (`holdScenes`)
  alone lost on a phone's network and after every deploy
  (`pnpm test:discover-arrive`, `pnpm test:sw`).
- A night scene sits behind each passage (`lib/clip-scene.ts`: what it
  names, else its theme's mood; pictures from `pnpm scenes:build`). Sky, land
  and water only — never Paradise, the Fire, people, animals or angels; no
  dawn behind warning or judgment; no moon or star behind a long ayah.
  Themes (`lib/quran-themes.ts`) are never shown as labels; an unsure
  stretch has none. `pnpm test:clip-scene`.
- **A listener's themes favour, never hide** (`themeWeight`, 0.5 to 2;
  `ClipThemeTaste`, own rows only, never summed across accounts): no part of
  the Qur'an leaves anyone's feed. Don't widen the bounds or add a crowd
  weight by theme without the owner.
- The pager is turned by hand (pointer events, transform per slide, no CSS var
  on the parent); taps read off the finger (`PAUSE_AFTER_MS`).
- **Auto scroll** (the owner's pick 1, Dec 11 2026; `lib/auto-scroll.ts`,
  `components/auto-scroll-switch.tsx`): off, a passage goes round; on, one
  heard to its end turns to the next (`atPassageEnd`), never under a finger
  or mid-turn, sound started before the slide moves, not counted as a
  swipe. Kept on the phone; the screen held awake only while on and
  sounding (leaving the app still stops the feed). The switch is a real
  `<input switch>` (iOS haptic) under a drawn one on a solved spring.
  `pnpm test:auto-scroll`.
- **Ask for the diagnostics panel paste (triple-tap "For you") before any
  speed fix**; nothing on this Mac is that phone. `pnpm test:phone discover`.
- The feed holds the Now Playing tile while it sounds (`lib/now-playing.ts`);
  closing the full player gives sound back to the feed; no mini player on
  Discover.
- The mini player is folded shut on Discover, never unmounted, and the feed
  is fitted to the top of the tabs (`<nav>` in `[data-bottom-stack]`) before
  its first paint; a swipe turns past half the screen or on a flick as the
  finger lifts; an ayah lit word by word waits all grey, white only as said;
  its box is centred between the tabs and the reciter's row, height kept.
  The feed never fades in over the old screen. A tab lights from the tap
  (`lib/tab-intent.ts`) and the router is asked a paint later; leaving
  Discover, the bar opens from the tap. `pnpm test:discover-arrive`.

### Accounts, privacy, notifications
- **Everyone is an `Account`**; owner id `owner`. Per-person data on
  `lib/account.ts` (`requestAccount`, `currentAccount`, `trackInclude`).
  Tester writes = `TESTER_WRITES` in `proxy.ts` only; a new personal route goes
  there and in `pnpm test:accounts`. Every owner-only route calls
  `ownerOnly(req)` (`pnpm test:owner-only`). Dev sign-in:
  `localhost:3000/api/dev/as?role=tester|owner`.
- Invites: a link works once (spent by the Get started POST, never by opening),
  the code always; groups at `/g/<code>` (an open one, `spots` set, takes a
  typed first name + initial up to its spots); one tutorial account resets on
  sign-in. Invite text must not parse as a link (`inviteMessage`).
- **A circle link is open to anyone a friend sends it to** (the owner, Dec 14
  2026; `app/c/[code]`, `lib/circle-newcomer.ts`): signed out, first name +
  initial make an account in the circle; signed in, one button and never a
  second account. New accounts count toward **50 on Layl** (`LAYL_SPOTS`),
  someone already on Layl joins past it. Signed out it shows the circle's
  title and members' names, never minutes. A circle code typed at sign-in
  goes to its page. `pnpm test:accounts`, `pnpm test:phone circlejoin`.
- A switched-off account holds no place in a circle: count members with
  `disabledAt: null`, as the board does (`pnpm test:accounts`).
- **An invite opened inside Instagram (any app's browser) is walled off**
  until opened in the phone's own browser (`InAppGate`, the owner's pick):
  nothing to continue with there; Instagram blocks the auto-jump
  (`pnpm test:phone ingate`).
- Settings → Testers needs `TESTERS_CODE`.
- **A tester names the reciter, and what they send is queued as it is sent**
  (the owner, Dec 10 2026; `lib/link-requests.ts` `sendLink`/`confirmFile`,
  `components/reciter-sheet.tsx`, `pnpm test:phone reciter`): an existing
  reciter by tap, a new one by
  typed name (`lib/tester-reciter.ts`: letters only, a spelling of one here
  is that one, never a second profile). The owner adds the photo. Sent with
  no reciter (an old build), it waits under Requests for the owner's tap as
  before. "Added" is read off a published recitation with that address,
  never stored. Five links, two files a day. `pnpm test:link-requests`.
- **A tester's recitation goes up unasked only when every check passes**
  (`lib/tester-post.ts` `mayPostUnattended`, run by the worker after the
  partial-ayat trim and **before** alignment, which waits until nothing is
  left to import; `pnpm import:worker` order is import → trim → post, then
  follow-along): one piece, not needsReview, a full range heard from the audio
  (never a title), confidence ≥ `AUTO_APPLY_CONFIDENCE`, and a reciter the
  library lists or this import made (a hidden reciter is never republished
  by a stranger). Anything else stays a draft: "Waiting for a look". Follow
  along and word by word come later as usual. The Mac has no VAPID keys, so
  it asks `/api/worker/published` and the server sends the notification;
  that route is public but takes only the worker key (`lib/worker-key.ts`,
  a hash of the shared DB password) before any query, or a stranger could
  keep Neon awake.
- **A tester's file is bounded** by size, two a day, 1GB waiting and seven
  days. Any path that removes a waiting row deletes its file first, and its
  queued job if not yet claimed (`dropFilesOf`, `declineLink`); the worker's
  sweep asks `stagedKeyIsReferenced` (`lib/staged-upload.ts`).
- **Credits names who posted a source, never a reciter** (`lib/credits.ts`,
  `components/credits-sheet.tsx`, `SourceCredit` per source link, filled by
  the worker and `pnpm sources:credits` at home, no proxy). A clip opens at
  `opensAtSeconds` (stored start + front cut, floored, never late); a
  mushaf's page is kept only once it answers. `pnpm test:credits`.
  **Who posted it shows under the reciter** in the player and on Discover
  (`components/credit-line.tsx`, `creditLine`; the owner's pick Dec 11
  2026, Credits behind ⋮ wasn't found): one tap to the original, a Discover
  passage at its own moment (`sourceSecondsAt`); the line's height is held
  so nothing moves (`pnpm test:phone credit`).
- **"Is this yours?" is public** (`app/claim`, `app/api/claim`: refuses
  before any query, then one insert; matched on Add). Take down unpublishes
  every recitation from that source and `takenDown` keeps the details save
  and the tester auto-post from republishing it (`pnpm test:rights`).
- **The privacy policy (`components/privacy-policy.tsx`) must stay true**: a new
  per-person table, tracker, cookie or service means a line and a new date.
  Caddy logs nothing identifying (`deploy/Caddyfile`; recreate caddy after
  changing it).
- **Usage is totals for everyone, a fixed list, never listening**
  (`lib/usage-events.ts`, `UsageCount`, Settings → Usage): no account column,
  no plays, no time of day, no typed words; written only while the DB is
  awake anyway. A new event goes on the list and through `pnpm test:usage`.
  A page error's text is kept 30 days with its kind of screen (`PageError`),
  only through `scrubError` (`lib/page-error.ts`) on the phone and the server,
  and only from a phone told of it (`components/policy-note.tsx`).
- **Today's minutes count along live** (`lib/today-listening.ts`,
  `useLiveToday`): each `/api/plays` answer carries `todaySeconds`, the
  phone adds what played since; "done" only from the server. A board and
  Home's circle row re-read on a timer that stops on an idle phone
  (`usePollWhileHere`; Neon). `pnpm test:circles`.
- **Others' listening shows in two places only: a circle's board, to its
  members, and a friend's profile** (`lib/circles.ts`, `lib/friends.ts`).
- **A friend's profile is order and two streak lengths, never a figure**
  (the owner's picks, Dec 21 2026; `lib/friends.ts`, `app/(app)/friend/[id]`,
  `pnpm test:friends`): friends are the people in your circles, read each
  time, plus anyone joined by a friend link (`app/f/[code]`, instant, both
  ways, a newcomer counts toward `LAYL_SPOTS`); no requests, no search. It
  shows streak and best, the month's top five reciters on Home's pedestal,
  the top three On repeat; no minutes, plays, goal or day leaves
  `getFriendProfile`. **Shut until the person has been told** (the one-time
  sheet or a join page that says it, `profileNoticeAt`) and while "Show my
  profile" is on; shut is name and picture only. A new way to become
  friends must say what friends see before the tap, and every read goes
  through `friendship()`. A friend's streak is counted on their day
  (`lib/friend-streak.ts`). Only a link friend can be removed.
- **A circle's board**
  (`lib/circles.ts`); **every circle's day is Central time** (the owner's
  pick, Dec 13 2026; `lib/circle-day.ts`, `CircleListenDay` written beside
  ListenDay on each report): pass `circleToday()`, never the viewer's date,
  and never read ListenDay for a board; 8 people a circle, 3 circles a person (`MAX_MEMBERS`,
  `MAX_CIRCLES`, the owner Dec 11 2026); no admin view, owner is a member like anyone. Only
  `metGoal` is sent, never the goal's length. Past days (`getCircleDays`,
  `components/circle-days-sheet.tsx`): the list swiped goes a day at a
  time, the chips and arrows a week (landing on that week's Saturday going
  back, its Sunday going forward; **a week is Sunday to Saturday** everywhere,
  the owner Dec 13 2026), back to the circle's first day, each member only from the day they joined (the
  owner, Dec 11 2026); never time of day. The day's most wears a crown there
  only, never on the board; your own #1 days a crown over the date chip.
- **A circle can finish the Qur'an together** (the owner's pick "All 30", Dec
  21 2026; `lib/circle-juz.ts`, `components/circle-quran.tsx`,
  `mockups/circle-quran`): a third tab, 30 juz, each taken by whoever taps it.
  **In Ramadan only** (the owner, Dec 22 2026; `lib/ramadan.ts`): it opens the
  night before and closes a day after by itself each year, last year's juz
  counting as open. To work on it, `JUZ_SEASON=2026-01-01` in
  `.env.development`; production ignores it.
  **The circle sees who has a juz and whether it is done**, never when, how
  far, or whether it was heard or ticked (`JuzHeard` is the person's own).
  No ranking, no count beside a person; "Qur'an", never "Khatm". A holder is
  read against the members each time (six ways out of a circle): gone, theirs
  to finish opens and theirs done keeps no face. It ticks itself only when
  every ayah was heard whole in the full player (`lib/juz-heard.ts`: a jump
  never counts; Discover and offline listening don't); loosen nothing there,
  Mark as done is one tap. A tile, its sheet and the Take line say what the
  circle sees before the tap. `pnpm test:juz`, `pnpm test:juz-phone`.
- **Push** (`lib/push.ts`, rules `lib/push-rules.ts`): streak reminder daily at
  its time while the goal is unmet; one daytime notification of any other kind
  per day (`daytimeTurnFree`). `pnpm test:push`, `pnpm test:push-send`.
  The reminder is held for a phone with no signal until its own midnight
  (`reminderTtlSeconds`), and the phone sends its zone on every return, not
  only on load (`pnpm test:zone-return`).
- **A person's day ends in one zone, their account's** (the owner's picks, Dec
  29 2026; `lib/day-zone.ts`, `Account.dayZone`, Settings → Time zone,
  `mockups/time-zone`): the streak, its reminder and every "today" and "this
  month" of their listening. The server works the date out (`accountToday`,
  `currentDayZone`), never the phone's word; `localDateKey()` reads the same
  zone. **A change starts tomorrow**, at the later of the two midnights, so no
  date repeats or skips. A phone in another zone asks once a trip
  (`components/travel-zone.tsx`), nothing moving until answered. Circles stay
  Central; Al-Kahf, daytime notifications and the night sky stay the phone's.
  `pnpm test:day-zone`, `pnpm test:phone travel`.
  **The streak reminder opens `/#streak`**: the streak moment's own night
  before the goal, Play at the bottom (`components/streak-waiting.tsx`, the
  owner's pick 3, Dec 14 2026); never when met or already playing. A hash,
  not a query: the worker's kept Home is matched by address
  (`pnpm test:phone streakreminder`).
- **"Keep listening" sends the streak moment's moon into the streak card's
  own moon** (the owner's pick, Dec 29 2026; `findLanding`,
  `components/streak-celebration.tsx`), same phase, never two at once. Where
  the card can't be seen it goes down with the water: never open or scroll
  anything to reach it, never into a play button. A paused recitation goes on
  from that tap (`pnpm test:phone streakending`).
- **A phone's notifications end with the sign-in**
  (`lib/stop-notifications.ts`): before the logout request, never waiting on
  `serviceWorker.ready`; signing in drops only someone else's
  (`pnpm test:signout`).
- **Neon's free plan is 5 GB of transfer a month per project**: the old
  project paused at it on Dec 16 2026 and production moved to project
  `layl`. Never read timelines (`ayahTimings`, 11 KB each, 34 MB for the
  library) you won't use; Discover reads them as it fills a page.
- **Anything reading the DB on a timer must let Neon sleep**
  (`lib/push-schedule.ts`, `lib/db-activity.ts`, queries `quietly`); the
  allowance running out takes the site down.

### Import pipeline and worker
- **Where work runs is stated** (`shouldQueueWork()`, `PIPELINE_MODE=queue` in
  prod). `scripts/import-worker.ts` runs the same pipeline
  (`lib/import-pipeline.ts`, `lib/upload-pipeline.ts`). Queued work is drafted
  (a tester's may then be posted by `postIfClean`, above).
- Uploads go phone → R2 direct (`app/api/admin/upload/direct`), staged objects
  deleted by the worker.
- A stale claim is **failed with a reason, never re-run**
  (`STALE_CLAIM_MINUTES`).
- Queueing kicks the worker (`lib/kick-worker.ts`); the Mac agent asks
  `/api/worker/queue` before touching the DB.
- Links stored canonical, matched by video (`lib/source-url.ts`,
  `findTrackFromSource`).
- Detection's default model prefers `ggml-quran-base.bin` when present, so the
  Mac drainer and production label alike.
- **The DB is backed up nightly** (`.github/workflows/backup-db.yml`),
  encrypted, random key name on the public bucket, newest 14 kept; it refuses a
  dump without tracks. Restore steps are in that file.
- Deleting a track prunes its reciter unless the profile has a photo
  (`lib/reciter-cleanup.ts`).

### UI and screens
- **A screen paints from what we have and data catches up**
  (`staleTimes.dynamic`, `public/sw.js`, `refresh-on-open.tsx`). Read the
  `staleTimes` comment before raising it. **A deploy must not empty the phone**
  (`warmShell`); `pnpm test:sw` after touching the worker.
- **Each kind of list has one home across tabs**; previews link with See all.
- **On repeat is this month's plays, last month's fading out** across it
  (`TrackListenMonth`, `lib/on-repeat.ts`; the owner, Dec 16 2026 and Jan 1
  2027): full on the 1st, nothing on the last day, so no month resets it.
  Anything not played in 30 days is out; topped up from those 30 days, never
  all-time. Kept by month, never by day (the day sheet's rule). Whether Home
  is a new account's still reads all-time (`pnpm test:on-repeat`).
- Home, Library, Search, first-open, sign-in, streak (moon of 14 days),
  follow-along and Discover layouts are the owner's picks from numbered
  mock-ups; see decisions.md before redrawing any. When a redraw is turned down
  twice, show the original with one light touch.
- Search is matched in memory (`lib/search-match.ts`, aliases in
  `lib/surah-aliases.ts`, `lib/reciter-aliases.ts`); `pnpm test:search`.
- **Searching an ayah ("2:255", "kahf 10") lists who recites it, a tap starts
  there** (`lib/verse-query.ts`, `searchVerse`, `ayahStart`): measured times
  only, refused where Follow along is; not wholly understood = no verse. It
  reads one ayah's timings in SQL, never timelines (Neon).
  `pnpm test:verse-search`, `pnpm test:search`.
- Surah art tiles are pre-rendered (`scripts/build-surah-art.ts`); `TrackArt`
  fallback order: cover, reciter photo, surah tile, initials.
- **The page is never shorter than the screen** (`html { min-height: 100lvh }`
  in `app/globals.css`): a Home Screen app lays an unscrollable page out 62pt
  short, and every fixed layer stops there. Check sheets in the Simulator's
  Home Screen app, not Safari (`pnpm test:phone fullheight`).
- **A screen opened from another starts at its top**
  (`components/scroll-top-on-push.tsx`): Next skips its own scroll when the
  new page's top is on screen, and under the clock a list scrolled <62pt
  passed its offset on. Back keeps its place (`pnpm test:phone pushtop`).
- A reciter page's Popular shows each surah's number, never its place: the
  column is the surah's number on the whole page (`pnpm test:phone popularnum`).
- A picture that runs behind the clock (the reciter band) mounts
  `TopFadeAtRest`, or the layout's status-bar fade covers its top in the Home
  Screen app (`pnpm test:phone band`).
- **Sheets and overlays portal to `document.body`** (`BottomSheet`, the
  cropper): drawn inside a `relative z-10` layer they sit under the tab bar
  (`pnpm test:phone sheets`).
- Sheets stand on the keyboard (`--keyboard-inset`, `keyboard-watch.tsx`),
  lifted **before** a field that focuses itself takes focus, lowered as it
  lets go; measure against `innerHeight`, never the root's `clientHeight`
  (`pnpm test:phone keyboard`). **A focused field must never be moved
  under where the keys will stand, even for a frame**: iOS scrolls the page
  for it, so a sheet with a field slides up around a field held still
  (`bottom-sheet.tsx`). Sheet motion is one curve, `cubic-bezier(0.32, 0.72,
  0, 1)` (`sheet-rise`, `use-swipe-to-close.ts`); the dim is its own layer.
  A field labelled "name" gets AutoFill Contact — avoid the word.
- **The account screen is the colour of the person's picture** (the owner's
  pick 2, Dec 14 2026; `components/profile-colour.tsx`): halo, streak number,
  calendar and the sky's tint. That screen only; the rest of the app is green.
- The account screen repeats nothing on Home: sky header, one numbers card,
  a calendar that swipes back month by month to the day joined (ringed
  gold; `streakRecord` `months`, `use-sideways-pager.ts`), History (`components/profile-sky.tsx`,
  `ListeningCard`). Its best streak and lit days follow the streak's own
  rules (`streakRecord`, `pnpm test:streak`), never days in a row.
  Settings rows lead with grey line icons (`SettingsIcon`), no coloured squares.
- **A calendar day opens that day's own figures** (the owner, Dec 14 2026;
  `components/day-sheet.tsx`, `MonthDay` in `lib/streak.ts`): time, goal,
  plays, and whose recitation it was (`/api/plays/day`, own rows). Only a day
  with something to say is a button (`dayOpens`), rows 44px. **Never which
  recitations**: no table keeps a day's tracks, and `lastPlayedAt` is only the
  latest play. Unknown (an old row's goal) is left out, never guessed. The
  sheet is its full height before the names land (`reciters` count).
  `pnpm test:phone daytap`, `pnpm test:streak`.
- **A sheet fetched on demand goes through `latePart`**
  (`components/late-part.tsx`), never bare `lazy` or a bare `void import()`:
  its file missing (no signal, a deploy) took the whole app down with the
  recitation (`pnpm test:page-errors`, on a production build).
- A recitation row is one button (whole row plays, only ⋮ at the right).
- **A missed day is won back, never forgiven by itself** (the owner's idea,
  Dec 31 2026; `winBack` in `lib/streak.ts` and `lib/listen-days.ts`,
  `components/streak-restore.tsx`): the day after one miss the streak reads 0
  with Restore; tapped, and double the goal listened that day (the extra at
  most 15 min), the missed day counts as a real one. Streaks of 3 or more,
  once a Sunday to Saturday week, only a win spends it. From `WIN_BACK_FROM`;
  clouds before it stay. The moon's light fails and goes dark: no cracks
  (turned down), and never the line "your days come back at 10". Once taken
  on, the normal goal is no moment, the double is. A day won back is a met
  day with a ring (their pick 2); app copy never mentions the cloud. The scenes share
  `components/streak-scene.tsx`. `pnpm test:streak`, `pnpm test:restore-phone`.
- **A missed day is forgiven by hand only when the owner asks**
  (`pnpm streak:forgive <name>`, `ListenDay.forgiven`): clouded, no minutes
  written, the week's win-back unspent. Every read feeding `computeStreak`
  selects `forgiven` (`pnpm test:streak`).
- **The daily goal asks before it changes** (the owner's picks, Dec 14 2026;
  `components/daily-goal.tsx`): a moon on a line of four stops, then an
  iPhone alert, "10 min starting tomorrow" (their words; "today" when today
  isn't met, the server's rule). No pills, no confirm sheet with a green
  button: those read "too AI" (`pnpm test:phone goal`).
- **A reciter's page has Continue, your bookmark in them** (the owner's
  pick, Dec 12 2026, renamed from "Up next" Dec 16; `lib/reciter-place.ts`,
  `components/reciter-place.tsx`): the one after the last you finished, in
  the page's order ("After Al-Baqarah"), or the one left partway ("Left at
  12:30"). Last played is that grey line, never a second row. `TrackState.resumePositionSeconds` null means **heard to the
  end**: a "start" writes 0 and a reset writes 0, never null
  (`pnpm test:reciter-place`).
- **A failed picture is drawn by a style rule, never by changing the
  `<img>`** (`lib/picture-fallback.ts`): a changed `src` before hydration
  is React's mismatch dialog in dev (`pnpm test:phone brokenpic`).
- **Follow is one button** (`components/follow-button.tsx`; the tour draws
  its `FollowFace`): as wide as "✓ Following" in both states so nothing
  beside it moves, one write at a time, a haptic on the tap
  (`lib/haptic.ts`). Never a second copy (`pnpm test:phone follow`).
- **"New" is green at the end of a row's grey line** (the owner's pick):
  three days from `publishedAt`, gone once you've played it, none where a
  list or a reciter's page holds more than 5 new (`lib/new-track.ts`,
  `pnpm test:new-track`).
  Anything in the bottom 32px of a full-screen view is under the stack fade.
- Toasts are z-[80]. Listening time reads as hours past 60 min, its minutes
  always kept, a large one on one line (`lib/listen-time.ts`,
  `pnpm test:phone longtimes`). Jumu'ah is maghrib to maghrib (`lib/sunset.ts`).
- Avatars: the owner's six emblems, thirty letters, five colours; nothing kept
  until Save. Ask before adding an emblem.
- Android is a tester's phone too (`lib/install-prompt.ts`).

## Conventions

- **Comments explain *why***, with the measurements behind tuned constants.
- **Reuse before adding**; several bugs came from parallel implementations.
- **`react-hooks/set-state-in-effect` is an error.** No synchronous `setState`
  in an effect body.
- **Four files have pre-existing lint errors** — `admin-client`,
  `player-provider`, `search-client`, `track-list`. Not yours.
- UI copy reads like a shipped app: labels and values, no explanatory sentences.

## Testing discipline

- **Never test destructively against the real library**: a throwaway `Track`
  with `sourceUrl` like `https://example.test/…`, deleted after; check files
  match rows.
- **Prove it, don't assert it.** Audio: `volumedetect` at exact offsets with a
  wrong-offset control. Detection: sweep the threshold. A new check must be
  shown to fail with the fix reverted.
- **React batches within one JS execution**: dispatch in one call, read the DOM
  in the next. Multi-tap gestures need real timing (second tap from a
  `setTimeout` ~150ms). Prefer functional `setState`. `onBlur` = `focusout`.
- Run `npx tsc --noEmit`, `npx eslint <files>` and **`pnpm build` before every
  push**.
- **Shipping**: push to main → wait for `Build image` → `./deploy/deploy.sh`
  (502 for about a minute). Don't `pgrep -f deploy.sh` from a shell containing
  that text. Old images fill the VM disk.
- **zsh doesn't split unquoted variables**: use `${=IDS}` or bash.
- **Phone behaviour is checked in the iOS Simulator, not inferred**
  (`mcp__Claude_Code_iOS_Simulator__control`). Its screenshots can lag — use
  `xcrun simctl io booted screenshot`; record motion with `recordVideo`; type
  in chunks; it plays audio (check by screenshots over time). It can't show the
  lock screen artwork, real network, or the home-screen icon.
- **`pnpm test:phone`** is the app in Playwright's WebKit at iPhone size;
  add a check per phone bug. Use `launchWebKit` (`scripts/webkit-ready.ts`) or
  an idle Mac refuses clicks. Playwright's WebKit empties Cache API on load and
  has no keyboard — don't chase those.
- **`pnpm test:motion`** presses every button on every screen and in the
  player and fails if anything appears or vanishes in one frame; run it
  after touching a sheet, overlay or anything that opens one.
- **`pnpm test:targets`** walks every screen for both sign-ins and holds the
  touch-target rule.
- **Scripts against production** override dotenv:
  `set -a; . ./.env; set +a; DOTENV_CONFIG_PATH=.env.worker DOTENV_CONFIG_OVERRIDE=true pnpm …`
  (+ `FORCED_ALIGN_PYTHON=…` for alignment). `--dry-run` count first.
- **`pnpm test:proxy` proves nothing locally**; run it from the deployed VM.
- **Real links are the test nothing replaces** (TikTok anywhere; YouTube from
  home; Instagram needs the reel's own address).
- **Every area has its own `test:*` script; run the ones for what you touched.**
  `grep '"test:' package.json` lists them all (~70), named after the file or
  feature (`test:edit-map`, `test:sunset`, `test:source-url`, `test:push-schedule`,
  `test:recording-map`, `test:missed-passes`…). What each holds is in
  decisions.md and the script's own header comment.

## How the user works

**When a request is vague, ask before drawing or building** (standing rule,
Dec 6 2026). Prefers being asked about genuine forks, wants the reasoning behind a
recommendation, expects claims backed by evidence. Ship milestones and check in
between them.

**Always take the fastest way, and call out slowness** (standing rule, Dec 12
2026): before a long run, estimate it and pick the fastest plan that keeps the
rules (one heavy job at a time, what matters first, only the part needed,
cache and batch); while it runs, say so unasked when something is slow (the Mac
on battery or asleep, two heavy jobs at once, batches timing out). No paid
compute, no loosened checks.
