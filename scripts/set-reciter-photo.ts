/**
 * Sets a reciter's photo from a local file.
 *
 *   pnpm tsx scripts/set-reciter-photo.ts "<reciter name>" <face.jpg> [--apply]
 *   pnpm tsx scripts/set-reciter-photo.ts "<reciter name>" <wide.jpg> --band [--apply]
 *
 * For photos found by hand (Nov 30 2026, mockups/reciter-photos). Both files
 * are square crops, capped at PHOTO_SHORT_EDGE and re-encoded like an upload.
 * Without --band it sets photoUrl, a face crop for every small picture of the
 * reciter, and clears bandPhotoUrl as an upload does. With --band it sets
 * bandPhotoUrl, the wide shot for the top of their page: the face about a
 * quarter of the width, its centre a quarter of the way down
 * (components/reciter-band.tsx). Set the face first, then the band.
 *
 * A NEW key every time, for the reason in scripts/shrink-images.ts: files are
 * served immutable and kept by the service worker, so a key's bytes never
 * change. The old object is left where it is as the backup; its URL is
 * printed, and putting it back is one UPDATE.
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { prisma } from "../lib/prisma";
import { putObject } from "../lib/storage";
import { PHOTO_SHORT_EDGE, shrinkImage } from "../lib/image-shrink";

async function main() {
  const [name, file] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const apply = process.argv.includes("--apply");
  const band = process.argv.includes("--band");
  if (!name || !file) throw new Error('usage: set-reciter-photo.ts "<name>" <file> [--band] [--apply]');

  const reciter = await prisma.reciter.findUnique({
    where: { name },
    select: { id: true, photoUrl: true, bandPhotoUrl: true },
  });
  if (!reciter) throw new Error(`no reciter named ${name}`);

  const input = readFileSync(file);
  const shrunk = await shrinkImage(input, "image/jpeg", PHOTO_SHORT_EDGE);
  const img = shrunk ?? { buffer: input, contentType: "image/jpeg", ext: "jpg" };
  const field = band ? "bandPhotoUrl" : "photoUrl";
  console.log(`${name} ${field}: was ${reciter[field] ?? "(none)"}`);
  if (!band && reciter.bandPhotoUrl) console.log(`  clears bandPhotoUrl ${reciter.bandPhotoUrl}`);
  console.log(`  new file ${Math.round(img.buffer.length / 1024)}KB`);
  if (!apply) {
    console.log("  (dry run; --apply to write)");
    return;
  }
  const url = await putObject(`reciters/${randomUUID()}.${img.ext}`, img.buffer, img.contentType);
  await prisma.reciter.update({
    where: { id: reciter.id },
    data: band ? { bandPhotoUrl: url } : { photoUrl: url, bandPhotoUrl: null },
  });
  console.log(`  now ${url}`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
