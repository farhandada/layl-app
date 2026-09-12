/**
 * Re-encodes the reciter photos and cover art already in storage.
 *
 *   pnpm images:shrink          # show what would change
 *   pnpm images:shrink --apply  # write it
 *
 * The one-off half of the change in lib/image-shrink.ts: new imports and
 * uploads are capped on the way in from now on, and this catches up everything
 * stored before that. Measured over this library in Sep 2026 it takes 599KB of
 * pictures to 363KB, and the nine of them home opens with were the largest
 * thing on that page by some margin — more than three times its gzipped
 * JavaScript.
 *
 * Writes a NEW key and repoints the row at it, rather than overwriting in
 * place. That is not tidiness: app/api/files/[...key]/route.ts serves these
 * with `immutable, max-age=31536000`, and the service worker now keeps them in
 * a cache it never revalidates (see MEDIA_CACHE in public/sw.js) precisely
 * because a key's bytes never change. Overwriting one would leave every phone
 * that had already seen it holding the old copy for a year with no way to
 * learn otherwise. A fresh uuid is a fresh URL, so the new file is simply
 * fetched.
 *
 * The old object is deleted only after the row points at the new one, matching
 * the upload route: a failure in between leaves a stray file, never a broken
 * image. Idempotent — a second run finds nothing left to gain and says so.
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { prisma } from "../lib/prisma";
import {
  COVER_SHORT_EDGE,
  PHOTO_SHORT_EDGE,
  shrinkImage,
} from "../lib/image-shrink";
import {
  deleteObject,
  getObject,
  guessContentType,
  putObject,
  storageKeyFor,
} from "../lib/storage";

type Target = {
  /** For the log only. */
  label: string;
  url: string;
  shortEdge: number;
  /** Repoints the owning row at the new URL. */
  repoint: (url: string) => Promise<unknown>;
};

const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;

async function readAll(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  return Buffer.concat(chunks);
}

async function collect(): Promise<Target[]> {
  const targets: Target[] = [];

  const reciters = await prisma.reciter.findMany({
    where: { photoUrl: { not: null } },
    select: { id: true, name: true, photoUrl: true },
  });
  for (const r of reciters) {
    targets.push({
      label: `photo   ${r.name}`,
      url: r.photoUrl!,
      shortEdge: PHOTO_SHORT_EDGE,
      repoint: (photoUrl) =>
        prisma.reciter.update({ where: { id: r.id }, data: { photoUrl } }),
    });
  }

  const tracks = await prisma.track.findMany({
    where: { coverUrl: { not: null } },
    select: { id: true, title: true, coverUrl: true },
  });

  /*
   * Covers are shared: an import that split into several tracks gave each of
   * them the same coverUrl. Grouped so the file is re-encoded once and every
   * row holding it is repointed together — otherwise the first track through
   * would delete the object the others still refer to.
   */
  const byUrl = new Map<string, typeof tracks>();
  for (const t of tracks) {
    const list = byUrl.get(t.coverUrl!) ?? [];
    list.push(t);
    byUrl.set(t.coverUrl!, list);
  }
  for (const [url, group] of byUrl) {
    const suffix = group.length > 1 ? ` (+${group.length - 1} more)` : "";
    targets.push({
      label: `cover   ${group[0].title}${suffix}`,
      url,
      shortEdge: COVER_SHORT_EDGE,
      repoint: (coverUrl) =>
        prisma.track.updateMany({
          where: { id: { in: group.map((t) => t.id) } },
          data: { coverUrl },
        }),
    });
  }

  return targets;
}

async function main() {
  const apply = process.argv.includes("--apply");

  const targets = await collect();
  if (targets.length === 0) {
    console.log("No stored photos or covers.");
    return;
  }

  let before = 0;
  let after = 0;
  let changed = 0;
  let skipped = 0;

  for (const target of targets) {
    const key = storageKeyFor(target.url);
    // A seeded track streams its art from mp3quran.net; there is no file of
    // ours behind that URL to re-encode.
    if (!key) {
      skipped++;
      continue;
    }

    const object = await getObject(key);
    if (!object) {
      console.log(`MISSING  ${target.label} — ${key}`);
      skipped++;
      continue;
    }

    const original = await readAll(object.stream);
    const shrunk = await shrinkImage(
      original,
      object.contentType || guessContentType(key),
      target.shortEdge,
    );

    before += original.length;

    if (!shrunk) {
      after += original.length;
      skipped++;
      console.log(`keep     ${target.label} — ${kb(original.length)} already lean`);
      continue;
    }

    after += shrunk.buffer.length;
    changed++;
    const saved = Math.round((1 - shrunk.buffer.length / original.length) * 100);
    console.log(
      `${apply ? "shrink " : "would  "} ${target.label} — ` +
        `${kb(original.length)} -> ${kb(shrunk.buffer.length)} (${saved}% off)`,
    );

    if (!apply) continue;

    const dir = path.dirname(key);
    const newUrl = await putObject(
      `${dir}/${randomUUID()}.${shrunk.ext}`,
      shrunk.buffer,
      shrunk.contentType,
    );

    await target.repoint(newUrl);

    await deleteObject(key).catch((err) => {
      console.error(`  failed to delete old object ${key}`, err);
    });
  }

  console.log(
    `\n${changed} to re-encode, ${skipped} left alone — ` +
      `${kb(before)} -> ${kb(after)}` +
      (before > 0 ? ` (${Math.round((1 - after / before) * 100)}% off)` : ""),
  );
  if (!apply) console.log("Nothing written. Re-run with --apply.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
