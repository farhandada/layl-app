/**
 * Downscaling the pictures before they go into storage.
 *
 * Uses ffmpeg, which is already a hard requirement of this app for everything
 * it does to audio — so this adds a capability rather than a dependency. No
 * sharp, no `next/image`: the optimizer cannot reach these files anyway,
 * because they are served from /api/files/ behind the password gate in
 * proxy.ts and its internal fetch carries no session (it gets the redirect to
 * /login and reports "The requested resource isn't a valid image").
 *
 * Why it matters: nothing between the source of an image and the phone ever
 * looked at its dimensions. A YouTube thumbnail arrives at 1280x720 and is
 * drawn in a 160px tile; a reciter photo uploaded outside the cropper arrives
 * at whatever the camera produced and is drawn at 44px. Measured on home in
 * Sep 2026 that was 561KB of photographs against ~170KB of gzipped
 * JavaScript — the largest thing the app downloads to open, by more than
 * three times, and all of it to fill slots a fraction of the size.
 *
 * The cropper in components/reciter-photo-cropper.tsx already caps what it
 * produces at 512px square, on the client, before upload. This is the same
 * ceiling applied to the paths that do not go through it.
 */
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

// Same override as the audio modules; expects a binary path, not a directory.
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const FFPROBE = process.env.FFPROBE_PATH || "ffprobe";

/**
 * The caps are on the SHORT edge, not the long one, because every place this
 * app draws one of these pictures is a square box with `object-cover` — so the
 * browser crops the long edge away and the short edge is what sets how sharp
 * the result looks. Capping the long edge instead would throw away the
 * dimension that matters and keep the one that gets discarded: a 1280x720
 * thumbnail would come out 720x405, which is *less* detail in the square than
 * the 720x720 the original gave.
 */

/**
 * Reciter photos. Matches OUTPUT_SIZE in the cropper, so a photo that skipped
 * the cropper ends up the size one that went through it would have been.
 *
 * 1200, not 512, since Nov 30 2026: the reciter page draws the photo edge to
 * edge (components/reciter-band.tsx), 402pt across, which a 3x phone fills
 * with ~1206px. At 512 every photo there was soft however good its source.
 * Measured on the five photos replaced that day, 1200px at JPEG_QUALITY is
 * 49-81KB each.
 */
export const PHOTO_SHORT_EDGE = 1200;

/**
 * Cover art. Higher than a photo because a cover is the one image here with a
 * full-screen use — the artwork in the now-playing sheet is `max-w-sm`, around
 * 330 CSS px, which a 3x phone would happily take ~990px for. 720 is where the
 * 16:9 thumbnails these come from already sit, so in practice this caps the
 * occasional oversized source rather than touching a YouTube cover at all.
 */
export const COVER_SHORT_EDGE = 720;

/**
 * JPEG quality, on ffmpeg's mjpeg scale where 2 is near-lossless and 31 is
 * unusable. 5 is around the quality=80 that is ordinary for web photographs,
 * and it is where most of the saving actually comes from: measured over this
 * library the caps above barely bite — the stored files are already near
 * them — so re-encoding is doing the work, taking 599KB of pictures to 363KB.
 */
const JPEG_QUALITY = 5;

/**
 * How much smaller the result has to be before it is worth keeping. Below
 * this, `shrinkImage` reports that it did nothing and the caller stores what it
 * already had. See the note where this is applied — it is what makes
 * re-encoding converge rather than nibble.
 */
const MIN_SAVING = 0.1;

/** What ffmpeg should write, by what came in. Anything else becomes JPEG. */
function targetFormat(contentType: string): { ext: string; contentType: string } {
  if (contentType === "image/png") return { ext: "png", contentType: "image/png" };
  if (contentType === "image/webp") return { ext: "webp", contentType: "image/webp" };
  // GIF is deliberately not preserved: a re-encode would keep only the first
  // frame, and a still JPEG is the honest result of that rather than a GIF
  // that lost its animation.
  return { ext: "jpg", contentType: "image/jpeg" };
}

export type Shrunk = { buffer: Buffer; contentType: string; ext: string };

/**
 * Scales an image down so its short edge is at most `shortEdge`, preserving
 * aspect ratio, and re-encodes it. Returns null when there is nothing worth
 * doing — the result came out no smaller, or ffmpeg could not read the input.
 *
 * Null rather than a throw, and never the other way round: this sits in the
 * middle of an import that has already downloaded and processed a recitation,
 * and a thumbnail ffmpeg cannot parse is not a reason to lose all of that. The
 * caller stores what it already had.
 */
export async function shrinkImage(
  input: Buffer,
  contentType: string,
  shortEdge: number,
): Promise<Shrunk | null> {
  const { ext, contentType: outType } = targetFormat(contentType);
  const dir = await mkdtemp(path.join(tmpdir(), "layl-img-"));
  const inPath = path.join(dir, `in.${ext}`);
  const outPath = path.join(dir, `out.${ext}`);

  try {
    await writeFile(inPath, input);

    /*
     * Fit the short edge to `shortEdge`, and never upscale.
     *
     * The branch is on orientation because which axis is short depends on it,
     * and `-2` on the other axis keeps the aspect ratio while rounding to an
     * even number of pixels (some encoders reject odd dimensions). `min(…)` is
     * the no-upscale half, and it is not optional: ffmpeg's own
     * `force_original_aspect_ratio=increase` would enlarge a 320px avatar to
     * meet a 512 cap, and re-encoding invented pixels made this library's
     * pictures *bigger* in total than leaving them alone.
     */
    const fit =
      `scale='if(gte(iw,ih),-2,min(iw,${shortEdge}))'` +
      `:'if(gte(iw,ih),min(ih,${shortEdge}),-2)'`;

    await execFileAsync(
      FFMPEG,
      [
        "-hide_banner",
        "-loglevel", "error",
        "-y",
        "-i", inPath,
        "-vf", fit,
        // Only meaningful for the JPEG path; ignored for png/webp.
        "-q:v", String(JPEG_QUALITY),
        // One frame, so an animated source cannot produce a video file.
        "-frames:v", "1",
        outPath,
      ],
      { timeout: 30_000, maxBuffer: 1024 * 1024 },
    );

    const buffer = await readFile(outPath);

    /*
     * Accept the re-encode only when it is meaningfully smaller — not merely
     * smaller. Two reasons, and the second is the sharp one.
     *
     * A file already at these dimensions and quality re-encodes to within a
     * percent or two of itself, sometimes larger (an already-optimised 9KB
     * JPEG reliably grows), and generation loss is real: every pass through a
     * lossy encoder costs a little more detail for nothing.
     *
     * And scripts/shrink-images.ts mints a fresh uuid for whatever this
     * returns, because the old URL is cached immutably on every phone that has
     * seen it. Without a floor here that script never converges: each run
     * would find another one percent, rewrite the file to a new URL, and make
     * every phone re-download the whole set to save a few hundred bytes.
     */
    const saved = 1 - buffer.length / input.length;
    if (saved < MIN_SAVING) return null;

    return { buffer, contentType: outType, ext };
  } catch {
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** The edge of the square the lock screen is given. */
export const ARTWORK_EDGE = 512;

/**
 * A square JPEG of a picture, for the lock screen.
 *
 * iOS draws whatever artwork a page hands it at whatever shape it arrives, so
 * the Now Playing tile was as tall or as wide as the photograph — and the
 * photographs here are 562x512, 512x766, 200x256, whatever the source gave.
 * A native player's artwork is always the same square, which is the whole of
 * why its lock screen looks composed and this one's looked incidental.
 *
 * Unlike `shrinkImage` this **does** upscale, deliberately. That function is
 * about not shipping pixels nobody sees; this one is filling a tile the OS
 * draws at most of the screen's width, and a small sharp square adrift in it
 * is the worse outcome.
 *
 * Cropped from a quarter of the way down rather than the centre: these are
 * portraits, and the centre of a tall portrait is a chest. A landscape source
 * has no spare height, so the same expression leaves it centred.
 */
export async function squareArtwork(
  input: Buffer,
  ext = "jpg",
): Promise<{ ok: true; buffer: Buffer } | { ok: false; reason: string }> {
  const dir = await mkdtemp(path.join(tmpdir(), "layl-art-"));
  const inPath = path.join(dir, `in.${ext.replace(/[^a-z0-9]/gi, "") || "jpg"}`);
  const outPath = path.join(dir, "out.jpg");

  try {
    await writeFile(inPath, input);
    const e = ARTWORK_EDGE;

    // The geometry is worked out here and handed to ffmpeg as plain numbers.
    // It was an expression twice — force_original_aspect_ratio, then an
    // if(gte(iw,ih),…) — and both ran on a laptop's ffmpeg 8 and failed on
    // the server's 5.1, which parsed the second as
    // "if(gte(iw,ih),512crop=512:512:…": the commas inside the quotes were
    // read as filter separators. Four integers cannot be misparsed.
    const probe = await execFileAsync(
      FFPROBE,
      [
        "-v", "error",
        "-select_streams", "v:0",
        "-show_entries", "stream=width,height",
        "-of", "csv=p=0",
        inPath,
      ],
      { timeout: 15_000 },
    );
    const [iw, ih] = probe.stdout.trim().split(/[,\n]/).map(Number);
    if (!(iw > 0 && ih > 0)) return { ok: false, reason: `unreadable image (${probe.stdout.trim()})` };

    // Short edge to `e`, the long one to whatever keeps the shape — rounded
    // up, so the square always fits inside.
    const scale = e / Math.min(iw, ih);
    const w = Math.max(e, Math.ceil(iw * scale));
    const h = Math.max(e, Math.ceil(ih * scale));
    const x = Math.floor((w - e) / 2);
    const y = Math.floor((h - e) / 4);

    await execFileAsync(
      FFMPEG,
      [
        "-hide_banner",
        "-loglevel", "error",
        "-y",
        "-i", inPath,
        "-vf",
        `scale=${w}:${h},crop=${e}:${e}:${x}:${y}`,
        // Full-range, and said so. A photograph decoded as limited-range
        // YUV (every AVIF here, and some JPEGs) is refused by ffmpeg's JPEG
        // encoder on the build the server carries unless it is told the
        // output is the full-range kind JPEG actually is.
        "-pix_fmt", "yuvj420p",
        "-strict", "unofficial",
        "-q:v", "3",
        "-frames:v", "1",
        "-update", "1",
        outPath,
      ],
      { timeout: 30_000, maxBuffer: 1024 * 1024 },
    );
    return { ok: true, buffer: await readFile(outPath) };
  } catch (err) {
    // The reason travels with the refusal. This first shipped returning null,
    // failed on the server for every picture while passing on a laptop, and
    // the only copy of why was in a log on a box nobody was attached to.
    const stderr = (err as { stderr?: string }).stderr ?? String(err);
    // The last few lines, not the last one: ffmpeg ends on a summary
    // ("Error while processing the decoded data") and names the cause above it.
    const tail = stderr.trim().split("\n").filter(Boolean).slice(-4).join(" | ");
    return { ok: false, reason: (tail || "ffmpeg failed").slice(0, 600) };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** The player's card colour (`--color-surface-2`), under the blurred copy as in `CoverArt`. */
const COVER_GROUND = "0x161f2a";
/**
 * CoverArt's blurred copy, at the square's size: `blur-2xl` (40px) on a
 * full-screen cover about 343pt wide, scaled to 512 — and drawn 125% large,
 * at 70% over the card colour, saturation 150%.
 */
const COVER_BLUR_SIGMA = 60;

/**
 * A cover for the lock screen, drawn whole the way the player draws it
 * (components/cover-art.tsx): the entire picture, fitted into the square,
 * over a blurred copy of itself filling it.
 *
 * The owner, Dec 1 2026, with the lock screen beside the player: Ahmed Ali's
 * "Al-Maidah 82 - Al-Anaam 18" cover was cropped to "aidah 82 - / naam 18 /
 * ED ALI" and half his face, while the player showed it whole. Covers are
 * mostly a video's 16:9 thumbnail; `squareArtwork`'s crop is right for a
 * reciter's portrait and wrong for these, which is why CoverArt exists.
 *
 * Plain numbers and no commas inside any one filter's expressions, for the
 * reason `squareArtwork` gives: the server's ffmpeg 5.1 reads them as
 * separators.
 */
export async function wholeCoverArtwork(
  input: Buffer,
  ext = "jpg",
): Promise<{ ok: true; buffer: Buffer } | { ok: false; reason: string }> {
  const dir = await mkdtemp(path.join(tmpdir(), "layl-cover-"));
  const inPath = path.join(dir, `in.${ext.replace(/[^a-z0-9]/gi, "") || "jpg"}`);
  const outPath = path.join(dir, "out.jpg");
  try {
    await writeFile(inPath, input);
    const e = ARTWORK_EDGE;
    const probe = await execFileAsync(
      FFPROBE,
      ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", inPath],
      { timeout: 15_000 },
    );
    const [iw, ih] = probe.stdout.trim().split(/[,\n]/).map(Number);
    if (!(iw > 0 && ih > 0)) return { ok: false, reason: `unreadable image (${probe.stdout.trim()})` };

    // The fill: short edge to 125% of the square, cropped to its centre.
    const big = Math.ceil(e * 1.25);
    const fillScale = big / Math.min(iw, ih);
    const fw = Math.max(e, Math.ceil(iw * fillScale));
    const fh = Math.max(e, Math.ceil(ih * fillScale));
    // The picture itself: long edge to the square, even sides for yuv.
    const fitScale = e / Math.max(iw, ih);
    const pw = Math.min(e, 2 * Math.round((iw * fitScale) / 2));
    const ph = Math.min(e, 2 * Math.round((ih * fitScale) / 2));
    const px = Math.floor((e - pw) / 2);
    const py = Math.floor((e - ph) / 2);

    const graph = [
      `[0:v]split=2[a][b]`,
      `[a]scale=${fw}:${fh},crop=${e}:${e}:${Math.floor((fw - e) / 2)}:${Math.floor((fh - e) / 2)},gblur=sigma=${COVER_BLUR_SIGMA},eq=saturation=1.5,format=gbrp[blur]`,
      `color=c=${COVER_GROUND}:s=${e}x${e},format=gbrp[ground]`,
      `[ground][blur]blend=all_expr=A*0.3+B*0.7[fill]`,
      `[b]scale=${pw}:${ph},format=gbrp[pic]`,
      `[fill][pic]overlay=${px}:${py}:shortest=1,format=yuvj420p[out]`,
    ].join(";");

    await execFileAsync(
      FFMPEG,
      [
        "-hide_banner", "-loglevel", "error", "-y",
        "-i", inPath,
        "-filter_complex", graph,
        "-map", "[out]",
        "-strict", "unofficial",
        "-q:v", "3",
        "-frames:v", "1",
        "-update", "1",
        outPath,
      ],
      { timeout: 30_000, maxBuffer: 1024 * 1024 },
    );
    return { ok: true, buffer: await readFile(outPath) };
  } catch (err) {
    const stderr = (err as { stderr?: string }).stderr ?? String(err);
    const tail = stderr.trim().split("\n").filter(Boolean).slice(-4).join(" | ");
    return { ok: false, reason: (tail || "ffmpeg failed").slice(0, 600) };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
