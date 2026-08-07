/**
 * Attaches curated reciter photos from public/reciters/ to the database.
 *
 *   pnpm reciters:images
 *
 * Drop a file named after the reciter's slug into public/reciters/ — e.g.
 * `mishary-alafasi.jpg` — and this points that reciter's photoUrl at it.
 * Reciters without a file keep photoUrl null and fall back to the generated
 * initials avatar, so this is entirely optional.
 *
 * Safe to re-run: it also clears photoUrl for files that have been removed.
 */
import "dotenv/config";
import { promises as fs } from "node:fs";
import path from "node:path";
import { prisma } from "../lib/prisma";
import { slugify } from "../lib/avatar";

const IMAGE_DIR = path.join(process.cwd(), "public", "reciters");
const EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp", ".avif"];

export async function linkReciterImages({ quiet = false } = {}) {
  const log = (msg: string) => {
    if (!quiet) console.log(msg);
  };

  let files: string[] = [];
  try {
    files = await fs.readdir(IMAGE_DIR);
  } catch {
    await fs.mkdir(IMAGE_DIR, { recursive: true });
  }

  // slug -> public path, e.g. "mishary-alafasi" -> "/reciters/mishary-alafasi.jpg"
  const bySlug = new Map<string, string>();
  for (const file of files) {
    const ext = path.extname(file).toLowerCase();
    if (!EXTENSIONS.includes(ext)) continue;
    bySlug.set(path.basename(file, ext).toLowerCase(), `/reciters/${file}`);
  }

  const reciters = await prisma.reciter.findMany({
    select: { id: true, name: true, photoUrl: true },
    orderBy: { name: "asc" },
  });

  let linked = 0;
  let cleared = 0;
  const missing: string[] = [];

  for (const reciter of reciters) {
    const slug = slugify(reciter.name);
    const found = bySlug.get(slug) ?? null;

    if (found && reciter.photoUrl !== found) {
      await prisma.reciter.update({
        where: { id: reciter.id },
        data: { photoUrl: found },
      });
      log(`  linked   ${reciter.name} -> ${found}`);
      linked++;
      continue;
    }

    // Only clear links we own — never touch an external URL set elsewhere.
    if (!found && reciter.photoUrl?.startsWith("/reciters/")) {
      await prisma.reciter.update({
        where: { id: reciter.id },
        data: { photoUrl: null },
      });
      log(`  cleared  ${reciter.name} (file no longer present)`);
      cleared++;
      // It has no photo now, so it belongs in the "missing" tally too.
      missing.push(`${slug}  (${reciter.name})`);
      continue;
    }

    if (!found && !reciter.photoUrl) missing.push(`${slug}  (${reciter.name})`);
  }

  return { linked, cleared, missing, total: reciters.length };
}

async function main() {
  console.log(`Scanning public/reciters/ …\n`);
  const { linked, cleared, missing, total } = await linkReciterImages();

  if (linked === 0 && cleared === 0) console.log("  no changes");

  console.log(
    `\n${total - missing.length}/${total} reciters have a photo.` +
      (linked ? ` Linked ${linked}.` : "") +
      (cleared ? ` Cleared ${cleared}.` : ""),
  );

  if (missing.length > 0) {
    console.log(
      `\nUsing a generated avatar. To add a real photo, drop a file into` +
        ` public/reciters/ with one of these names (any of ${EXTENSIONS.join(", ")}):\n`,
    );
    for (const entry of missing) console.log(`  ${entry}`);
  }
}

// Only run the CLI when invoked directly, not when imported by the seeder.
if (process.argv[1] && process.argv[1].includes("link-reciter-images")) {
  main()
    .catch((err) => {
      console.error("\nFailed:", err.message);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
