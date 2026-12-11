<img src="docs/readme/banner.svg" width="100%" alt="Layl: Quran recitations, read along ayah by ayah">

<p align="center">
<img src="https://img.shields.io/badge/Next.js-111111?style=for-the-badge&logo=nextdotjs&logoColor=white" alt="Next.js"> <img src="https://img.shields.io/badge/TypeScript-111111?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript"> <img src="https://img.shields.io/badge/PostgreSQL-111111?style=for-the-badge&logo=postgresql&logoColor=white" alt="PostgreSQL"> <img src="https://img.shields.io/badge/Prisma-111111?style=for-the-badge&logo=prisma&logoColor=white" alt="Prisma"> <img src="https://img.shields.io/badge/Tailwind-111111?style=for-the-badge&logo=tailwindcss&logoColor=white" alt="Tailwind"> <img src="https://img.shields.io/badge/Docker-111111?style=for-the-badge&logo=docker&logoColor=white" alt="Docker"> <img src="https://img.shields.io/badge/Google_Cloud-111111?style=for-the-badge&logo=googlecloud&logoColor=white" alt="Google Cloud"> <img src="https://img.shields.io/badge/Cloudflare_R2-111111?style=for-the-badge&logo=cloudflare&logoColor=white" alt="Cloudflare R2"> <img src="https://img.shields.io/badge/GitHub_Actions-111111?style=for-the-badge&logo=githubactions&logoColor=white" alt="GitHub Actions">
</p>

<p align="center">
  <img src="docs/readme/layl-demo.gif" width="300" alt="Layl demo: paste a recitation link, Layl finds the surah and every ayah, then read along">
</p>

## Overview

A Next.js 16 PWA for streaming Quran recitations. Paste a YouTube, Instagram or TikTok link, and the import pipeline works out which passage is being recited and timestamps every ayah for live read-along.

- **Passage detection:** the surah, ayah range and reciter are parsed from the source title, then verified against the audio with whisper.cpp. A Quran-only gate rejects anything that isn't recitation.
- **Forced alignment:** per-ayah timestamps drive the read-along view, so the Arabic and the translation track playback in real time.
- **Streaming:** `/api/files` implements HTTP Range, which iOS Safari requires for seeking. Bulk audio is served straight from R2 and the mp3quran CDN, never proxied through the VM.
- **Cost controls:** the storage quota is claimed with a conditional `UPDATE` in Postgres, so concurrent uploads can't overshoot. Upload routes are rate limited, and a Cloud Function unlinks billing if spend passes budget. See [Staying inside the free tier](#staying-inside-the-free-tier).
- **Social:** circles with invite codes, plus a daily listening leaderboard and streaks.

## Architecture

```
iPhone (PWA) ──HTTPS──▶ Caddy ──▶ Next.js app ──▶ PostgreSQL (Neon)
      │                              │
      │                              └─▶ import worker: yt-dlp → ffmpeg → whisper.cpp → alignment
      └──── audio streamed directly from Cloudflare R2 / mp3quran CDN
```

Deploys: GitHub Actions builds the Docker image (whisper.cpp takes 3+ hours to compile on the VM's quarter vCPU), pushes it to GHCR, and the GCE `e2-micro` pulls and restarts. Migrations run on boot.

---

## About the name

Named for the night — it is dark-only by design and mostly listened to after
one. Installed to the home screen it runs as its own app; the icon is a mihrab,
generated along with the favicon by `npx tsx scripts/build-icons.ts`.

---

## Running it locally

You need PostgreSQL, ffmpeg and yt-dlp. On macOS:

```bash
brew install postgresql@16 ffmpeg yt-dlp
brew services start postgresql@16
createdb quran
```

Then:

```bash
pnpm install
cp .env.example .env    # then edit it — see "Environment" below
pnpm exec prisma migrate dev
pnpm seed               # loads ~1,140 tracks from 10 well-known reciters
pnpm dev
```

Open http://localhost:3000 and sign in with your `ADMIN_PASSWORD`.

### Useful commands

| Command | What it does |
| --- | --- |
| `pnpm dev` | Start the dev server |
| `pnpm seed` | Seed a curated set of reciters from mp3quran.net |
| `pnpm seed --all` | Seed all 241 reciters the API lists (very large) |
| `pnpm seed --reciter=Ajmy` | Seed only matching reciters |
| `pnpm durations:backfill` | Fill in the length of any recitation that doesn't have one |
| `pnpm reciters:images` | Attach photos from `public/reciters/` (and list missing filenames) |
| `pnpm reciters:prune` | List reciters with no recitations (`--apply` to remove) |
| `pnpm test:recitation <dir>` | Check the Qur'an-only gate against labelled `P_*`/`N_*` audio |
| `pnpm test:parse-title` | Check what surah and ayah range get read out of a video title |
| `pnpm ayat:align <id>` | Work out when each ayah is recited, for the follow-along view |
| `pnpm ayat:align --played` | Same, for everything you've actually listened to (`--all`, `--force`) |
| `pnpm test:ayah-align <audio> <surah>` | Check those timings against the real audio |
| `pnpm suggestions:export` | Read the suggestion box (`--json`, `--csv`, `--status new`) |
| `pnpm db:check` | Verify the database connection |
| `pnpm db:studio` | Browse the database in Prisma Studio |
| `npx tsx scripts/build-icon-svg.ts && npx tsx scripts/build-icons.ts && npx tsx scripts/build-splash.ts` | Regenerate the app icon, favicon and launch screens (not `make-icons.ts`, which draws the old crescent) |

---

## Environment

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string |
| `ADMIN_PASSWORD` | The single shared password for the app |
| `SESSION_SECRET` | Signs the session cookie — keep secret |
| `STORAGE_DRIVER` | `local` for development, `r2` in production |
| `R2_ACCOUNT_ID` etc. | Cloudflare R2 credentials, only when driver is `r2` |
| `STORAGE_QUOTA_BYTES` | Ceiling on total stored bytes. Defaults to 8GB, under R2's free tier |
| `YTDLP_PATH` / `FFMPEG_PATH` | Optional overrides if the binaries aren't on `PATH` |

Generate a session secret with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

## How the pieces fit

- **Seeded tracks** stream directly from mp3quran.net's CDN — nothing is copied
  into your storage, and their servers support HTTP Range so seeking works.
- **Imported and uploaded tracks** are stored by you, via the storage adapter in
  `lib/storage.ts`.
- **`/api/files/[...key]`** serves your own files and implements HTTP Range.
  This is not optional: iOS Safari refuses to seek in audio without it.
- **Auth** is one password (`lib/auth.ts`) and an HMAC-signed cookie, checked in
  `proxy.ts` (Next 16's replacement for `middleware.ts`). There are no user
  accounts by design.

### Honorifics

A reciter's title lives in `Reciter.honorific`, never in `name`. Names arrived
with titles already attached from two directions — the mp3quran.net seed
("Shaik Abu Bakr Al Shatri") and early YouTube autofill ("Qari Ibrahim Idris") —
and a title inside the name field breaks sorting, search and autofill matching
alike. `name` is now canonical and clean.

Everyone defaults to **Qari**. **Sheikh** is set by hand, and the bar is a formal
position or recognised scholarly standing — Imam of Masjid al-Haram or
an-Nabawi, a doctorate in a religious discipline — not renown as a reciter.

An import will take a title *the source itself used*, but only from directly in
front of the name it took: a caption reading "Sheikh Fulan" is stating how he is
addressed, whereas a title found loose elsewhere in the same caption as likely
belongs to someone mentioned in passing. `honorificInFrontOf` in
[lib/honorifics.ts](lib/honorifics.ts) is that adjacency rule, and it
canonicalises the spelling on the way through — "Shaykh", "Shaik" and
"Ash-Shaykh" all become Sheikh, so the column doesn't fill up with four
spellings of one title.

Two things keep that from repeating the mistake that put titles in the name
field. It is only ever written when the import **creates** the reciter, which
already costs a confirmation tap — an existing profile is never overwritten,
because that title may have been chosen by hand and a caption is not grounds to
overrule it. And when a source disagrees with a profile you already have, the
import form says so and offers the swap as a tap rather than taking it. Academic
titles ("Dr", "Prof") are still stripped out of names but never stored as
honorifics: they attach to lecturers and guests more often than to whoever is
reciting.

Change one from the reciter's profile page — the honorific above the name is a
button, offering Qari, Sheikh, or anything typed in. It shows **only** on the
profile; grids and lists keep bare names so nothing crowds or truncates, which is
why `ReciterSummary` in [lib/types.ts](lib/types.ts) deliberately omits the field.

The one-off cleanup lives in
[scripts/backfill-honorifics.ts](scripts/backfill-honorifics.ts), with a
researched source note per reciter:

```bash
pnpm reciters:honorifics          # show what would change
pnpm reciters:honorifics --apply  # write it
```

It keys on the *cleaned* name, so running it twice changes nothing the second
time.

`stripHonorific` in [lib/honorifics.ts](lib/honorifics.ts) is deliberately
narrower than `stripDecoration` in
[lib/extract-reciter.ts](lib/extract-reciter.ts): that one also drops particles
like "al" to compare two names loosely, which would turn "Abu Bakr **Al** Shatri"
into "Abu Bakr Shatri". This one only removes leading titles, and treats an
article as part of a title ("Al-Qari") but never on its own.

### Reciter photos

Every reciter shows a picture on the grid, their detail page, and as player
artwork when a recitation has no cover of its own.

If `Reciter.photoUrl` is set, that image is used. If it's null — which is the
default, and always the case for newly imported reciters — the UI falls back to
a generated avatar: the reciter's initials on a colour derived from their name.
It's a pure function of the name, so it's identical on the server and client and
stable forever.

Two details that matter in practice: particles are skipped when picking initials
("Maher Al Meaqli" gives MM, not MA), and hues come from 24 evenly spaced
buckets crossed with two lightness levels rather than a continuous range. A
continuous hue produced avatars 3° apart, which read as the same colour — a real
problem here, where plenty of names share initials.

There are two ways to add a real photograph:

- **Upload one** — hover the avatar on a reciter's page and pick an image. It's
  stored through the same storage adapter as track audio, so it follows
  `STORAGE_DRIVER` to R2 on deploy. Photos are never lifted from a video
  thumbnail; that would just capture whatever frame happened to be first.
- **Drop files in bulk** — put images in `public/reciters/` named after each
  reciter's slug and run `pnpm reciters:images`. Run it with no files present
  and it prints the exact filename every reciter expects. See
  [public/reciters/README.md](public/reciters/README.md).

Removing a photo restores the generated avatar.

The app ships with no reciter photographs: they're pictures of real people, so
supply only images you have the right to use.

### Track lists

Every row carries its own play button, drawn at all times rather than on
hover — the app is used from a phone, where a hover-only control is one that
never appears at all. Tapping the row plays it too; the button is there so it's
obvious that it can be.

Each row also shows how long the recitation runs, at every screen width, since
picking between a two-hour Al-Baqarah and a forty-second Al-Fatihah is most of
what the list is for. The mp3quran.net API doesn't publish durations, so seeded
tracks arrive with none. Two things fill them in: playing a track reports what
the browser read off the file (`app/api/plays/route.ts`), and
`pnpm durations:backfill` probes the rest of the library up front — ffprobe
reads the header and the file size over a range request rather than downloading
the audio, so it costs a few hundred milliseconds and a few KB per track.
A length that can't be read stays a dash; a wrong one would be worse.

### The player

Tap the bottom bar to open the full now-playing view, which holds:

- **Resume** — the queue, current track and position are saved to
  `localStorage` and restored on load. It deliberately comes back *paused*:
  iOS blocks autoplay without a user gesture, so resuming playback
  automatically would just fail. Useful when a surah runs two hours.
- **Repeat** — off / all / one. Repeat-one is the one you want for memorising.
- **Speed** — 0.75× to 2×, for following along.
- **Sleep timer** — 5–60 minutes, or "end of this recitation". Checked on
  `timeupdate` as well as on an interval, because background tabs throttle
  timers but audio keeps firing events while it plays.
- **Queue** — see what's next and tap any track to jump to it.

### Following along with the recitation

Open the now-playing view and, if the recitation has been aligned, there's a
**Follow along** row under the controls. Tapping it opens the Arabic, an ayah
to a line, with the one being recited lit up and the page scrolling itself to
keep it in the middle. Tap any ayah to jump to it. Scroll it yourself to read
ahead and it stops following for six seconds, then picks the recitation back
up on its own.

Spotify licenses its synced lyrics from people who tapped along to the song by
hand. Nothing like that exists for a particular reciter's particular recording,
so the timings are worked out here — which turns out to be *easier* than lyrics
in general, because the words are already known. The Qur'an is vendored at
`data/quran-uthmani.txt`, so the question is never "what is he saying", only
"how far in is he", and that is a much better behaved problem.

What happens is that whisper transcribes the whole recording with timestamps
and `lib/ayah-align.ts` walks that transcript against the surah the track is
filed under, forwards, one cursor. Whatever the recording contains that *isn't*
that surah leaves no mark — a Taraweeh recording is a rakah at a time, so
between the stretches of the surah there's an Al-Fatihah and the dhikr of rukuh
and sujood, and none of it belongs to any ayah. Those stretches get no timing
and nothing is highlighted through them, which is the honest answer: a
highlight sitting on the wrong ayah is the same mistake as a wrong label.

It costs nothing but time on your own machine — no API, no per-minute
transcription service. New imports get their timings from the worker as part of
the job that already downloads and checks them. Everything already in the
library has to be asked for:

```bash
pnpm ayat:align --played
```

Reckon on the recording's own length again in whisper, give or take, and on
every mp3quran stream having to be fetched before it can be transcribed — so
this is an evening's job for the whole library, not a moment's. A track that
hasn't been aligned simply doesn't show the button.

The timings are checked against the audio rather than trusted:
`pnpm test:ayah-align` cuts ten seconds out of the recording at each time the
aligner reports and asks the corpus, separately, which ayah that sounds like.
On the two recordings held locally it lands on the right ayah 6 out of 6 and 7
out of 8, against 0 out of 11 for the same probes taken from deliberately wrong
offsets.

One side effect worth knowing: because alignment reports the range it actually
found, it will disagree with a wrong label. The Ash-Shu'ara recording in the
library is filed as ayat 1–217 and in fact stops at 104. The follow-along view
shows what's really there; it doesn't rewrite the label, because that's a
decision for you and the "needs tagging" queue.

### Detecting surah, ayah and reciter from the title

Importing parses the source title and prefills the form —
`Abdullah AbulNajah, Surah Ikhlas, Ayah 1-3` becomes reciter *Abdullah
AbulNajah*, surah *112 Al-Ikhlas*, ayah *1–3*. Everything stays editable, and
any field it can't determine is simply left blank.

**Both the title and the caption are read** for the surah and ayah range.
Instagram titles every reel `Video by <handle>` and puts the real text in the
description, so a title-only parser finds nothing there. A placeholder title is
recognised and the caption leads instead.

**Reciter names are found separately, and never from the description**
([lib/extract-reciter.ts](lib/extract-reciter.ts)). Descriptions are prose, and
scanning them for a name yielded sentence fragments — one import was credited to
"VRIC on their channel on March th". Names come from the title or the channel
only, and only when they clear every one of these:

- no English function word (kills prose), no month name (kills upload dates)
- no brand marker — `Underrated Qurra`, `Quran Vibes`, `Islamic Media Productions`
- no digits, no internal dots (kills handles like `idris.academyy`), four words max
- the channel is only consulted when something marks the video as a recitation,
  or a channel called "Blender" becomes a reciter

A smaller set (`Official`, `TV`, `HD`, `Channel`) is stripped rather than
rejected, so `Mishary Rashid Alafasy Official` still yields a name. Anything
that fails leaves the field **blank** — a wrong reciter creates a junk profile
that has to be hunted down later, while a blank one costs a dropdown click.

Extracted names are matched against existing reciters before a new profile is
created, on token overlap with edit-distance tolerance: `Adeeb Bari` resolves to
a stored `Qari Adeeb Bari`, `Mishary Alafasy` to `Mishary Alafasi`, and
`Abdul Basit Abdul Samad` to `Abdulbasit Abdulsamad`. A one-word name only
matches when exactly one reciter could be meant.

When a surah is identified, the recitation is **named after what was recited** —
`Al-Furqan`, `Al-Mulk 1–5`, `Al-Baqarah 255` — rather than keeping the source's
own title. Editing the title by hand stops it being regenerated.

Two pieces do the work:

- **[lib/surah-match.ts](lib/surah-match.ts)** folds names to a normal form
  instead of listing every spelling, so Yaseen/Ya-Sin, Noor/Nur and
  Ikhlaas/Ikhlas all land on the same key. A short alias table covers what
  folding can't reach — English names (*Cave*, *Opening*) and irregulars like
  *Rehman* or *Kausar*. Both the article-stripped and unstripped forms are
  indexed, because "An'am" genuinely starts with "an" and stripping it
  unconditionally broke the match.
- **[lib/parse-title.ts](lib/parse-title.ts)** reads the ayah range
  (`Ayah 1-3`, `verses 1 to 13`, `18:1-10`) and the reciter. An existing
  reciter named in the title is matched by id; otherwise a name is extracted
  after discarding noise words and honorifics. It won't guess a reciter unless
  the title looks Quranic at all — otherwise "Just a cooking video" yields a
  reciter called "Just a cooking".

Matching is on whole words, never substrings: surah 38 is *Sad*, and a
substring search finds it inside "sadaqah".

**Ayah ranges come only from explicit numeric patterns** — `Ayah 1-20`,
`51:1-30`, `Verses 5 to 10`, `Ayah 1 - Ayah 45`. Blank means "the whole surah"
in the form, so a wrong number silently changes what the entry claims; anything
less than a clear pattern leaves both fields empty. That last form matters more
than it looks: writing the unit twice is normal, and a pattern expecting a bare
number after the dash fails on it, falls through to the single-ayah case, and
files a 45-ayah recitation as ayah 1 to 1.

**Uploads covering several surahs are not guessed at.** A Taraweeh recording
titled "Surah Qaf + Surah Adh-Dhariyat" names two, and picking either one
mislabels it, so the surah and ayah fields stay blank and the form offers the
choice — each button carrying that surah's own range, read from the text beside
it. Only surahs announced by the word "Surah" count towards this; an
unannounced match is usually a reciter whose name happens to be one
("Surah Furqan — Qari **Ibrahim** Idris" names one surah, not two).

Two traps worth knowing about, both fixed:

- **Reciters are often named after surahs.** Ibrahim, Muhammad, Yusuf, Maryam
  and Nuh are all surahs *and* common names, so stripping surah words from names
  turned "Qari Ibrahim Idris" into "Idris". A segment is now discarded only when
  it *describes* a surah — it says "Surah …", or it is nothing but a surah name.
- **English surah names are everyday words.** *Time* is Al-Asr, *Man* is
  Al-Insan, *Light* is An-Nur. Matching those anywhere tagged a holiday video
  captioned "had a great time" as surah 103, so English names now resolve only
  when the text is clearly Quranic. Arabic transliterations match unconditionally.

### Home page and recommendations

The home page leads with what you're most likely to want:

1. **The night card**: the streak (a moon that fills over fourteen days and
   then begins again, with the full moons you have earned counted beside
   the week) and, in the same card, one thing to play: the recitation you
   were last in, or something to start with. On Jumu'ah, Al-Kahf takes that
   place with a wheel of reciters to choose from.
2. **Your circles**, one row each.
3. **Also in progress**: the others you stopped partway through. Tapping one
   resumes at the saved position and queues that reciter's following surahs.
4. **On repeat**: the six you play most.
5. **Most listened this month**: your top four reciters by minutes, the
   first three with a gold, silver and bronze medal.
6. **Recently added**: four, the newest in the library.
7. **Popular in Layl**: the six reciters everyone listens to most.

On repeat and Most listened are previews. Their "See all" opens the account
screen, which keeps the full lists under the same names, the way an app
previews a shelf and keeps the whole list in one place. Each kind of list has
one home: recents are Home's, favourites, playlists and reciters are
Library's, and the account screen is your listening profile and Settings.
Sections hide themselves until something has been played.

Playback reports to `POST /api/plays` — `start` counts a play, `progress` saves
the position, `ended` clears it. Progress is throttled to every 15 seconds:
`timeupdate` fires roughly four times a second, and the position only needs to
be good enough to resume from. Reports use `keepalive` so one issued as the page
closes still arrives.

The same reports **backfill durations**. Seeded tracks arrive with duration 0
because mp3quran.net doesn't publish it, so the browser sends what it read off
the file the first time you play a track. A known duration is never overwritten.

Recommendations are intentionally frequency-based — no similarity model, no
embeddings. For a single-person library that's what's actually useful.

### Trimming dead air

Imports detect silence at the start and cut it, so playback begins at the
recitation rather than a few seconds of nothing. There's a toggle on the import
form, and the result is reported after saving ("Trimmed 4.2s of silence from the
start").

**It only removes silence.** A spoken intro is audio, not silence, so it
survives — cutting those needs speech recognition, which is the separate
content-detection feature. Detection uses ffmpeg's `silencedetect`, so there's
nothing extra to install and no per-minute cost.

The guards in [lib/audio-trim.ts](lib/audio-trim.ts) matter more than the
detection: a trim is declined unless the silence starts within 0.5s of the
beginning, lasts at least 1s, is under 120s, and is less than half the
recording. A 0.25s pre-roll is kept so no syllable is clipped. Nothing is
re-encoded — `-ss` before `-i` with `-c copy` seeks to an mp3 frame boundary,
which is far finer than the pre-roll.

When a trim happens, the untouched download is kept as `originalAudioUrl` and
the ⋮ menu offers **Restore untrimmed audio**, which puts the original back and
deletes the trimmed copy. No original is stored when nothing was cut, so this
costs no extra space on the common case.

### Splitting a recording that covers several surahs

One upload often runs through more than one surah. The ⋮ menu offers **Split
into separate tracks**, which turns the recording into a track per surah — each
with its own title, surah, ayah range, and its own entry in playlists and search.

Play through to where one surah ends, press **Cut at playhead**, and label the
pieces. The earlier piece keeps the labels it already had; the new one starts
blank. Picking a surah fills in its title.

Cuts are nudged onto the nearest pause within 15s, using the same
`silencedetect` pass as the trimmer ([lib/audio-trim.ts](lib/audio-trim.ts)
exports `findSilences` for both). A reciter always pauses between surahs, so the
honest cut is the middle of that pause rather than wherever the playhead
happened to stop — that's what keeps a slice from clipping the last syllable of
one surah or the Bismillah of the next. Nothing is re-encoded: `-ss` before `-i`
with `-c copy` is lossless and slices a 37-minute recording in about 0.2s.

**Splitting replaces the original.** The pieces take its place and its audio file
is deleted; re-importing the source URL brings the whole recording back. Playlist
entries and the favourite flag follow the first piece rather than being lost.

Two tracks from one video is why `sourceUrl` is no longer unique on its own — the
unique constraint is `(sourceUrl, sourceStartSeconds)`, so the same link still
can't be imported twice, but the pieces of one recording can coexist. Offsets are
absolute within the original source, so splitting a piece again still records
where it came from.

Only tracks whose audio we host can be split; the seeded mp3quran.net ones stream
from elsewhere, so the menu item is hidden for them.

#### Finding the seams automatically

When the probe spots more than one surah, the import form offers **Split it into
separate tracks**. Checking it makes the import listen to the whole recitation
and work out where each surah starts, then cut there — no manual scrubbing.

Opt-in rather than automatic because it transcribes the *entire* recording
instead of the first five minutes that ordinary detection uses. On an M4 that's
about 12s for a 14-minute recording, and the whole import — download, transcribe,
align, slice, upload — came to 29s. Still local, still free.

[lib/detect-boundaries.ts](lib/detect-boundaries.ts) does it in three passes,
because none of them is reliable alone:

1. **Coarse.** Slide a 5-line window over the transcript and ask the corpus
   matcher which surah it is. Stable, but a window straddling a seam is decided
   by whichever surah fills more of it — measured 21s early on a real video.
2. **Smooth.** Drop runs shorter than three windows. A surah lasts minutes; a
   one-window blip is a coincidental match on common phrasing, and without this
   step An-Nahl briefly "became" Al-Baqarah.
3. **Refine.** Within a bracket around each coarse seam, pick the split
   maximising A-coverage before it and B-coverage after. Scoring the whole
   bracket rather than classifying each line matters: transcription of melodic
   recitation is lossy enough that individual lines score zero for *both* surahs.

Coverage counts runs of two or more shared words, not three — the ayat opening
Adh-Dhariyat are two words long, and a three-word floor scored the very line that
marks the seam at zero, pushing the cut 11s late.

Ayah ranges come from the **span** of matched ayat, not `detectAyahRange`'s
longest unbroken run — that reported complete Surah Qaf as ayah 14–33. A section
is contiguous recitation by construction, so garbled ayat in the middle shouldn't
shorten it.

Nothing is cut unless every section clears `MIN_SECTION_CONFIDENCE`. One surah,
an unmatched transcript, or a shaky section all fall back to a single track, and
the form says which — the manual editor above is then right there. A wrong cut
silently mislabels both halves, which is worse than no cut.

Imports log what was decided, alongside the `[probe]` line:

```
[split] https://www.youtube.com/watch?v=AMPgpibqT_0
     1. Qaf            whole surah  conf 0.69  from the start
     2. Adh-Dhariyat   1-30         conf 0.91  cut 612.978s (snapped to a pause)
```

That video's description reads "Complete Surah Qaf, Ayah 1 - Ayah 45 + Surah
Adh-Dhariyat, Ayah 1 - Ayah 30" — the split above was derived from the audio
alone, without reading it.

### Editing a recitation's audio

⋮ → **Trim** opens a waveform of the recitation. Put a cut wherever you like with
**Split** (or a double-tap), then tap any piece to grey it out. Removing an intro
and removing a cough in the middle are the same gesture, so there's one idea to
learn rather than two.

**Nothing is ever overwritten.** `Track.editMap` records the edit as segments —
`{ start, end, keep }`, offsets in the *original* — `originalAudioUrl` keeps the
untouched audio, and `audioUrl` is a render of one against the other. Every save
re-derives from the original rather than the previous render, which is what makes
edits non-compounding: widen a cut made weeks ago and you get the same result as
if you'd made it that way first time.

The model is [lib/edit-map.ts](lib/edit-map.ts), kept free of Node imports so the
browser and the server share it — [lib/audio-edit.ts](lib/audio-edit.ts) spawns
ffmpeg, so importing it from a component would drag `child_process` into the
client bundle. Records written in the earlier `{ trimStart, trimEnd, cuts[] }`
shape are read forward into segments, verified to produce identical ranges.

Cutting is lossless: kept stretches are copied with `-c copy` and joined with the
concat demuxer, also `-c copy`. Applied on save rather than during playback,
because [components/player-provider.tsx](components/player-provider.tsx) is one
shared audio element carrying the queue, Media Session, resume position and play
reporting — skipping regions live would make the reported duration a lie.

The editor plays `originalAudioUrl`, not `audioUrl`. Its waveform, timestamps and
edit map all describe the original, so playing the render would desync the
playhead from the audio the moment a track has been edited once.

#### Zoom, and why the waveform is hand-drawn

Long surahs need 5–10 cuts, which needs zoom, which needs the strip to scroll
with cut markers and segment shading staying exactly on top of it. The waveform
is therefore drawn to a canvas here rather than by a library: wavesurfer scrolls
inside its own shadow root, putting that alignment out of reach — the same shadow
DOM that made its 6px region handles awkward to enlarge. Owning the canvas means
the scroll container, the zoom level and the overlay all measure from one number.

Peaks still come from the server ([lib/audio-peaks.ts](lib/audio-peaks.ts)):
decoding a 37-minute recitation in the browser is several hundred MB, and this
app is installed on a phone.

Pinch to zoom, or the +/− buttons on desktop. Past the fitted width a minimap
appears showing the whole track, which pieces are kept, and where the viewport
sits. Zoom survives placing cuts.

#### Suggested gaps

Opening the editor scans for long quiet stretches with `findQuietStretches`
([lib/audio-trim.ts](lib/audio-trim.ts)). They appear as amber regions to click,
adjust or ignore; **nothing is ever removed automatically**.

**The noise floor is set from each recording, not fixed.** This originally used
an absolute -35 dB and reported no gaps at all on a Taraweeh recording that
plainly has sujud pauses. The reason: peak level across this library runs from
0.0 dB on the seeded downloads to -15.7 dB on a phone-recorded import, and that
recording's *mean* was -27.4 dB — so its room tone never dipped under a -35 dB
floor and nothing ever registered as quiet. The floor is now `max_volume - 12 dB`,
measured per file:

| floor | gaps found on that recording |
|---|---|
| fixed -35 dB | 0 |
| max - 16 dB | 2 |
| max - 14 dB | 3 |
| **max - 12 dB** | **4 — including the sujud pauses at 4:15 and 8:10** |

A continuous single-surah recitation still returns nothing at max-12, so this
isn't simply flagging everything.

**The duration threshold defaults to 3s**, not 6s. Real sujud pauses in that
recording measure 2.8–5.3s, so 6s excluded every one of them while the ayah-level
breaths it was meant to avoid are only 1–2s. A slider adjusts it with an
immediate re-scan.

Gaps touching either end are excluded: identifying an intro as "this is
Al-Fatihah" would need speech recognition, so trimming the front stays a manual
drag.

#### Why the editor draws its own controls

The waveform comes from wavesurfer, but every interactive element over it —
trim handles, cut regions, the live selection — is plain DOM in
[components/track-audio-editor.tsx](components/track-audio-editor.tsx), and
wavesurfer runs with `interact: false`.

Its regions plugin renders into a shadow root with **6px** resize handles, which
is both awkward to style through `::part` and far too small to grab deliberately.
Owning the layer means the trim handles can carry a 28px hit target behind a slim
visual bar, a drag can mean "select this stretch" rather than "seek here", and
the confirm button can sit on the selection itself.

### Detecting the passage from the recitation itself

When the title says nothing useful, the import falls back to identifying the
passage from content. Everything runs locally — no API, no key, no per-minute
cost.

The chain, cheapest first:

1. **Title / caption parsing** — free and instant.
2. **Audio** — [whisper.cpp](https://github.com/ggml-org/whisper.cpp) transcribes
   the recitation, and the transcript is matched against the Qur'an corpus. This
   is the reliable path: it works on every import, captions or not.
3. **On-screen captions** — OCR of burned-in Arabic, a bonus fast-path. It costs
   a second download on top of the audio, so it only runs when the first two
   found nothing, and only for clips under five minutes.

Setup:

```bash
brew install whisper-cpp tesseract tesseract-lang
mkdir -p ~/.cache/whisper-models && cd ~/.cache/whisper-models
curl -LO https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin
```

**`base` (141 MB) is the model to use.** `tiny` is 67 MB smaller and 0.1s faster
but failed to produce a usable transcript of recitation at all — it declined
rather than answering wrongly, which is the safe failure, but it's no use.
Nothing larger was needed. Detection adds roughly a second to a short import;
only the first five minutes of audio is transcribed, which caps the cost of a
two-hour surah.

Every path is optional — if whisper or tesseract is missing, that step is
skipped and the import still succeeds.

### Trusting a detection

Detections at or above **0.80** are applied. Below that the guess is still
stored, but the recitation is flagged `needsReview` and lands in
**Library → Needs tagging** with its guess and score shown, rather than being
treated as final. A wrong ayah label on a Qur'an archive is worse than an
absent one, and a silently mislabelled recitation is unlikely to be caught later.

The threshold sits in an empty band, not on a boundary: measured against this
corpus a correct passage scores 0.84–0.96 while an unrelated one lands near
0.36. Opening **⋮ → Edit details** and saving counts as confirmation — the
record becomes `manual` and leaves the queue whether or not you changed anything.

`detectionMethod` (`title` / `audio` / `ocr` / `manual`) and
`detectionConfidence` are stored on every recitation, so it's always clear where
a label came from.

### Fixing metadata

Anything the title parser couldn't determine is surfaced rather than left
silently blank. **Library → Needs tagging** lists every recitation with no surah
identified, and explains the cost: it won't appear when searching by surah, and
doesn't count towards its reciter's coverage.

**⋮ → Edit details** on any track opens an editor for title, reciter, surah and
ayah range. `surahName` is always derived server-side from the number, so the
two can't drift apart, and a reversed ayah range is corrected rather than
rejected.

The import form and this editor share the same field components
([components/metadata-fields.tsx](components/metadata-fields.tsx)), so a
correction offers exactly the same choices as the original import.

> There is deliberately **no audio transcription**. Identifying surah and ayah
> from the recitation itself would need Arabic speech recognition — a paid API,
> or a local Whisper model that's multi-GB, slow per import, and weak on
> classical Arabic with tajweed. Title parsing plus a fast manual fallback gets
> the same outcome for nothing.

### Debugging a bad autofill

Every probe logs what each field was filled from, or why it wasn't, to the dev
server console. Reading a misfire out of the form alone means guessing which of
four heuristics went wrong; this says so directly. Silent in production.

```
[probe] https://www.youtube.com/watch?v=…
    title      no match
    reciter    "Abdullah Abualnaja" via existing
    surah      AMBIGUOUS — 2 surahs named (Qaf, Adh-Dhariyat); left blank …
    ayah       no match (ambiguous: each surah has its own range)
    candidates 2
```

### Coverage per reciter

Each reciter page shows how much of the Qur'an you've collected for them — the
count of distinct surahs, how many are partial, and a chronological log of what
was imported when.

This is derived from the tracks themselves rather than kept in its own table. A
separate log would need writing on every import and delete, and would drift the
moment either path missed an update.

### Empty reciter profiles

Reciters are created automatically during import, so one left with no
recitations is an artefact rather than something curated. Deleting a
recitation removes its reciter when that was the last one, and
`pnpm reciters:prune` clears out any left from before that existed.

Hard delete rather than archive, for the same reason: there's nothing in an
auto-created profile worth keeping, and re-importing recreates it. An uploaded
photo is deleted with it; a file in `public/reciters/` is left alone.

### Removing things

The `⋮` menu on any track handles adding to a playlist, removing it from the
playlist you're currently viewing, and deleting it from the library outright.
Deleting also removes the stored audio and cover — but only for tracks you
imported or uploaded. Seeded tracks just point at mp3quran.net, so there's
nothing of yours to delete.

### Adding recitations

The **Add** tab has two modes:

1. **From a link** — paste a YouTube, TikTok or Instagram URL. The server probes
   it with yt-dlp to prefill the title, thumbnail and duration, you edit whatever
   you want, then it downloads the audio, converts it to mp3 with ffmpeg, and
   saves it. Only those three hosts are accepted, and every subprocess is
   spawned with an argv array so a URL can never inject shell commands.

   **Instagram usually needs cookies.** It serves most reels only to signed-in
   users and rate-limits hard by IP, so an anonymous fetch typically fails. Set
   one of these in `.env` and imports start working:

   ```bash
   YTDLP_COOKIES_FROM_BROWSER=chrome   # or firefox, safari, edge, brave
   # or, if you'd rather export a file:
   YTDLP_COOKIES_FILE=/path/to/cookies.txt
   ```

   The app detects which case you hit and says so — login wall, rate limit, or
   expired cookies — rather than reporting a generic failure.

   **YouTube sometimes needs cookies too, but for a different reason.** It
   isn't a login wall — it's a bot check against the server's IP, which a
   perfectly public video can still trip. yt-dlp reports it as "Sign in to
   confirm you're not a bot," and the app's error message says so rather than
   implying the video is private. Running locally, the fix is the same cookies
   mechanism above: export `cookies.txt` from a browser signed into YouTube.

   **Deployed, cookies aren't enough** — see [The import
   queue](#the-import-queue) below.

   Deployed, a `YTDLP_COOKIES_FILE` path doesn't survive a redeploy — the
   container filesystem is replaced every time (same caveat as local storage,
   below). Base64 the file instead and set it as `YTDLP_COOKIES_B64`; the
   container decodes it back to a file on every boot, so it survives
   redeploys and only needs updating when the cookies themselves expire:

   ```bash
   base64 -i cookies.txt | pbcopy   # macOS; paste it into .env.production
   ```
2. **Upload a file** — pick an mp3/m4a you already have. Uploads are capped at
   an hour and 300MB; anything longer has to be split up or come in by link.

#### The import queue

Deployed, YouTube imports don't run on the server at all. They can't: YouTube
challenges every yt-dlp call from a datacenter address — the probe as well as
the download — and the VM's is one. Cookies don't reliably settle it either,
because the bot check weighs the *address* alongside the session, so a cookie
jar exported at home can still be refused when it's replayed from Oregon.

**First, check that a JavaScript engine is reachable.** YouTube signs its media
URLs with a JS challenge, yt-dlp enables `deno` and nothing else by default, and
the app image has no deno — so through Sep 2026 every signed format was
discarded and the phone was told *"Requested format is not available"*. That
sentence names format selection, which is why it cost weeks: it reads as a
player-client problem and no player client can fix it. `jsRuntimeArgs` in
`lib/extract.ts` now points yt-dlp at the node binary already running the app,
and `YTDLP_JS_RUNTIME` overrides it. Measured on the same video, same yt-dlp,
same client, the engine the only difference: without one, "Only images are
available for download"; with node, nine formats carrying audio.

Second, try a different **player client** — it's free, it's one environment
variable, and it needs no rebuild:

```bash
YTDLP_PLAYER_CLIENT=web_embedded
```

YouTube weighs which client is asking as well as where from. Set it in
`.env.production` and restart the stack — it's read per call, so trying a value
costs a restart rather than a rebuild.

**Use `web_embedded`.** Measured against a real download in Aug 2026, it is the
only client that completes one:

| client | result |
| --- | --- |
| `web_embedded` | downloads |
| `android_vr`, `ios`, `mweb`, default | picks format 251, then **403** on the media URL |
| `web`, `web_safari`, `tv` | "Requested format is not available" — that was the missing JS engine above, not these clients; re-measure before trusting this row |

The 403 group is the trap, because it *looks* fine until the bytes are asked
for: format selection succeeds, `--simulate` passes, and only a real download
fails. If you re-test this, download something — a simulation cannot see it.

Leave it unset locally. Your own connection isn't the problem, and unset is
yt-dlp's own default.

If no client works, the remaining options all cost something: a residential
proxy is a monthly bill, and a PO-token provider buys nothing for the clients
above — they don't use PO tokens — while yt-dlp's own guidance is that tokens
no longer clear the bot check in most cases anyway. Nothing here is allowed to
cost money, so the fallback is the one free thing that always works: fetch from
an address YouTube is happy with, which is one you already have at home.

So a blocked link is queued rather than refused:

1. Paste the link on your phone. The Add form tries to read it, YouTube
   refuses, and the form offers to queue it instead of showing the failure.
2. **It's the same form, already filled in.** Only the *download* is blocked by
   address — the metadata isn't, so the form fetches the title, channel,
   thumbnail and description from the YouTube Data API (or, with no key set,
   from the keyless oEmbed endpoint) and runs them through the same surah
   parser and the same reciter rules a directly-probed link gets. You get a
   thumbnail, a title, a surah, an ayah range and a reciter suggestion to
   correct before queueing, rather than a bare URL.

   Everything you set travels with the job, so what comes back is what you
   left. Anything you leave blank is still the worker's to answer: no title
   means it names the track from its own probe, no surah means it listens to
   the recitation. Blank asks the question; it doesn't answer it "none".

   The reciter is the one field that is *asked* for rather than offered, since
   a reciter's name is never inferred from video metadata and nothing
   downstream will fill it in later.
3. Run the worker at home. It claims the job, does the fetch from your own
   connection, and writes to production storage and database directly:

   ```bash
   pnpm import:worker          # polls until Ctrl+C
   pnpm import:worker --once   # drains a single job, then exits
   ```

It runs the identical pipeline the direct import route runs — same recitation
gate, same detection, same splitting. Only the machine doing the downloading
differs, which is the entire point. TikTok and Instagram don't fight back this
way and still import directly on the server.

##### Draining it automatically

Running the worker by hand is fine when you're the only one queueing. Once
anyone else shares the password it isn't: they have no idea whether "queued"
means five minutes or Thursday, and a link that sits for days reads as one that
vanished. A launchd agent asks the site every 30 seconds whenever the Mac is awake
and drains the queue when it changed. A job is imported and, for a tester,
posted before any follow-along is measured; alignment runs once nothing is
waiting:

```bash
mkdir -p ~/Library/LaunchAgents && sed "s|__REPO__|$PWD|g" scripts/com.quran-app.import-worker.plist > ~/Library/LaunchAgents/com.quran-app.import-worker.plist && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.quran-app.import-worker.plist
```

To stop it:

```bash
launchctl bootout gui/$(id -u)/com.quran-app.import-worker
```

It logs every run to `~/Library/Logs/quran-app/import-worker.log`, and posts a
macOS notification when the worker can't *run* at all — no network, production
unreachable, a missing binary — at most once every six hours, so a laptop that
spends a week off the network doesn't produce a week of alerts. A recording
refused by the recitation gate is not that: the worker records it against the
job and exits cleanly, because the gate turning down a nasheed is it working.

The agent is deliberately quiet until `.env.worker` exists, so installing it
before filling in credentials does nothing rather than alerting every 5
minutes. It also sets its own `PATH` — launchd starts jobs without Homebrew on
it, and every binary this depends on lives there.

Copy `.env.worker.example` to `.env.worker` first: the worker writes to
**production**, so it needs the deployed `DATABASE_URL` and the R2
credentials, not the local-dev values in `.env`. Never commit it.

Pending and failed jobs stay listed under the Add form with the reason they
failed, so a link queued from your phone can't vanish silently.

**When YouTube changes something.** The symptom is jobs failing at the worker
rather than at the server, and the fix is almost always a newer yt-dlp
(it's pinned in the `Dockerfile` — see the comment there — so a redeploy ships
a known version rather than whatever the base image happens to have):

```bash
brew upgrade yt-dlp
```

Check <https://github.com/yt-dlp/yt-dlp/releases> for what changed. yt-dlp
ships extractor fixes within days of a YouTube change, which is why chasing
them beats building around them.

#### Only Qur'an gets in

Both modes listen to the recording before keeping any of it, and refuse anything
that isn't Qur'an recitation — a podcast, a lecture, a nasheed, an English video
with an Arabic-sounding title. Nothing is written when a recording is turned
away: no track, no file, and no reciter profile.

This exists because the passage matchers can't tell. They answer "which surah is
this most like", which has an answer for *any* audio, and a MrBeast video
uploaded as a test came back confidently labelled Surah Yusuf. The gate asks the
opposite question — how much of the recording is explained by the Qur'an — by
transcribing three minutes sampled from across it and scoring what fraction of
the distinct word pairs appear in the corpus. Sampled from across it, not from
the front, so an hour of podcast behind thirty seconds of Bismillah doesn't pass.

It needs whisper. Where whisper isn't installed the recording can't be checked,
and an unverifiable upload is refused rather than waved through — so the
`Dockerfile` builds `whisper-cli` and ships the models.

**Two models, and they are not interchangeable.** Detection — working out which
surah and which ayat — runs a Whisper fine-tuned on Qur'anic recitation
(`tarteel-ai/whisper-base-ar-quran`, Apache 2.0), built by
`sh scripts/build-quran-model.sh`. The gate runs a *general* `small`. That split
is deliberate and load-bearing:

|                                | general `base` | Qur'an fine-tune |
| ------------------------------ | -------------- | ---------------- |
| Al-Hashr, 1:48 TikTok, mujawwad | 0.784          | **0.950**        |
| Al-Baqarah, 24-minute prayer    | 0.685          | **0.862**        |
| Ash-Shu'ara, 13 minutes         | 0.589          | **0.907**        |
| *Arabic news bulletin*          | *0.195*        | *0.290*          |
| *lecture quoting hadith*        | *0.400*        | *0.484*          |

The fine-tune is better at reading recitation **because** it is biased toward
producing Qur'anic Arabic — and the last two rows are that same bias showing up
where it isn't wanted. The gate asks how much of a transcript the Qur'an
explains, which only means something while a podcast transcribes into something
that doesn't look like Qur'an. Put the fine-tune on the gate and every negative
drifts toward the 0.6 bar; the worst real one on record, an Arabic nasheed, is
already at 0.500.

Note the third row too: at 0.589, general `base` scored a real recitation *below*
the gate's own threshold. Whichever model you use, `pnpm test:recitation` over a
folder of `P_*`/`N_*` clips is how you find that out before your library does.

A check that *dies* rather than answering is tried once more before the
recording is turned away — an import has already paid for a download and a
transcode by that point, and ffmpeg or whisper being killed once shouldn't cost
all of it. If it fails again the refusal names the command, how it died and the
last thing it printed, right there on the screen. It used to say "see the server
log", which is not a place you can go from a phone.

Run `pnpm test:recitation <dir>` over a folder of `P_*`/`N_*` audio to see where
the threshold sits before changing it.

Note that downloading from YouTube is against YouTube's Terms of Service,
regardless of what the content is. The mp3quran.net API used by `pnpm seed` is
published for exactly this kind of use and is the cleaner source where it has
what you want.

---

## Deploying

**[`deploy/README.md`](deploy/README.md) is the deployment guide** — a free
Google Compute Engine `e2-micro` running the app, its worker and Caddy under
Docker Compose, with Postgres on Neon and audio on Cloudflare R2. It covers the
VM, the hostname, the certificate and the variables, in the order they have to
be done in.

The app needs real `yt-dlp`, `ffmpeg` and `whisper` binaries, so it ships a
`Dockerfile` rather than a detected runtime. GitHub Actions builds the image and
pushes it to the registry on every commit to `main`; the VM only pulls it,
because that build takes over three hours on a quarter-vCPU. Migrations run on
boot.

> **Use R2 in production.** With `STORAGE_DRIVER=local`, uploads are written to
> the container's filesystem and are lost on every redeploy. The database rows
> would survive and point at files that no longer exist. Set
> `R2_PUBLIC_BASE_URL` too — GCE's free egress allowance is 1GB/month against
> ~28MB per recitation, so audio has to reach the phone without passing through
> the VM.

### Volume levelling

A phone capture and a studio download don't sit at the same volume, so the
player levels them: `Track.loudnessLufs` holds a measured figure and the volume
is derived from it at playback. Nothing is baked into the file — this is an
archive, and the audio is never re-encoded.

Levelling only ever turns a track **down**. Lifting one needs Web Audio, and an
element routed through Web Audio goes silent the moment iOS backgrounds Safari
or the phone locks, which would cost background playback on the platform this
app is mostly used from. So loud recordings come down toward the target and
quiet ones stay as they are — the same direction Spotify goes.

A track with no measurement plays untouched, which is what makes the backfill
optional and resumable:

```bash
pnpm loudness:measure --limit 200    # 25 at a time by default
```

It downloads each recording to read it, most-played first, so the levelling is
audible from the first batch rather than the last.

**Production needs its own pass.** Measurements live in the database, so a
local backfill does nothing for a deployed library — see below.

### Carrying measurements to production

Two things about a recording are measured rather than published: how long it
runs (the mp3quran API doesn't say, so seeded tracks land at 0 and the track
list shows a dash) and how loud it is. Both live in the database, so a local
backfill leaves a deployed library exactly as it was.

Durations fill themselves in slowly — playing a track writes its real length
back — but only for what you've already listened to. The rest needs a pass:

```bash
pnpm durations:backfill        # cheap: a header read per track, a minute or two
```

Loudness is not cheap, and on R2 `loudness:measure` can't open a stored file by
path at all, so it skips exactly the uploads and imports. Rather than measure
everything twice, carry both figures over from wherever they were measured:

```bash
pnpm measurements:export --out measurements.json
DATABASE_URL=<production> pnpm measurements:apply --in measurements.json
```

Rows are matched on `(sourceUrl, sourceStartSeconds)`, the pair already under a
unique constraint and the only identity shared between two databases — track
ids are cuids and won't match. Applying fills blanks only, judging each field
separately, so a row that already knows its duration can still be given a
loudness; `--overwrite` replaces what's there.

### Staying inside the free tier

R2 bills on two meters — bytes stored and operations — and Cloudflare has no
server-side spend cap, so the app enforces its own. Both limits exist because
there is one shared `ADMIN_PASSWORD`: anyone who has it can upload, and a
friend who doesn't know there's a ceiling shouldn't be able to produce a bill.

- **Bytes.** `STORAGE_QUOTA_BYTES` (default 8GB, under the 10GB free tier) is
  claimed in Postgres before each write and returned on delete. The claim is a
  conditional `UPDATE`, so concurrent uploads can't both be told there's room
  for only one of them — a plain read-then-write check would let a burst
  overshoot.
- **Operations.** The upload and import routes are rate limited per client
  address, since a rejected request still costs an operation. The limiter is
  in-process, which holds on a single container; running more than one
  instance multiplies the effective limit and is the point to move it into
  Postgres or Redis.

Neither covers a leak of the R2 credentials themselves — those bypass the app
and can only be revoked from the Cloudflare dashboard.

---

## The suggestion box

A quiet **Suggest a feature** row at the foot of the home page opens a sheet
with a kind (feature / bug / content / other), the note itself, and an optional
email. It's somewhere to put a thought that arrives mid-listen without leaving
the screen that prompted it — which is why it's a sheet and not a page.

It sits **behind the password gate** like everything else, so in practice it's
an idea inbox for whoever holds the password rather than a public form. Opening
it to the outside would mean adding `/suggest`-style paths to `PUBLIC_PATHS` in
`proxy.ts`, at which point the rate limit stops being a precaution and becomes
the only thing standing in front of an unauthenticated write — and the
in-process limiter resets on every deploy.

Notes are capped at 1000 characters and limited to five per ten minutes per
client address, reusing `lib/rate-limit.ts` rather than adding a second
throttle. The cap and the category list live in `lib/suggestions.ts` so the
textarea and the route can't disagree about them.

### Reading them

Nothing in the app lists suggestions back — deliberately. A triage screen is
worth building once there's a backlog to triage, and the library screens are
for listening. Until then:

```bash
pnpm suggestions:export
```

Newest first, with each note's id. `--status new` narrows it to the untriaged,
`--json` pipes somewhere, and `--csv` opens in a spreadsheet (properly quoted,
so a note containing a comma or a line break survives the trip). Marking one
handled is a one-liner, which a plain run prints at the end:

```bash
psql $DATABASE_URL -c "UPDATE \"Suggestion\" SET status='done' WHERE id='<id>'"
```

Status is an enum (`new`, `planned`, `done`, `declined`) rather than free text,
precisely because it's edited by hand — a typo would otherwise create a silent
fifth state that no query filters on.

---

## Installing on your iPhone

Open the deployed URL in Safari, tap Share, then **Add to Home Screen**. It
launches standalone with no browser chrome, and the lock screen shows the track
title, reciter and artwork with working play/pause/skip via the Media Session
API.

## Sharing a video straight into it

The Add screen opens on a link when one is put in its address:
`/admin?url=<the video's link>`. It fetches the link as it opens — the same
Fetch the button does — and nothing is imported until **Add to library** is
pressed.

That is enough for an iOS Shortcut to put "Layl" in the share sheet of
TikTok, YouTube and Instagram:

1. In the **Shortcuts** app, make a new shortcut and turn on **Show in Share
   Sheet**, accepting **URLs**.
2. Add the action **URL Encode**, with **Shortcut Input** as its text.
3. Add the action **Open URLs**, with the address
   `https://<your site>/admin?url=` followed by the **URL Encoded Text**
   variable from the step above.
4. Name it "Add to Layl".

Share a video, pick the shortcut, and the form arrives in Safari already
filled in from the audio, waiting for a reciter. It opens in Safari rather
than in the home-screen app — iOS gives a shortcut no way to open an
installed web app — so Safari has to be signed in to the site too.

