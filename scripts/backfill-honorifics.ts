/**
 * Moves honorifics out of reciter names and into their own field.
 *
 *   pnpm reciters:honorifics          # show what would change
 *   pnpm reciters:honorifics --apply  # write it
 *
 * The titles below were researched against mosque listings, Wikipedia and
 * established Islamic media, then reviewed by hand — not inferred from video
 * metadata, which is what put the wrong ones in the name field to begin with.
 *
 * Keyed on the *cleaned* name so the script is idempotent: running it twice, or
 * after a name has already been fixed, changes nothing the second time.
 */
import "dotenv/config";
import { prisma } from "../lib/prisma";
import { DEFAULT_HONORIFIC, splitHonorific } from "../lib/honorifics";

/**
 * Reciters addressed as "Sheikh", with why.
 *
 * The bar is a formal position or recognised scholarly standing, not renown as
 * a reciter. Anyone absent from this list gets "Qari" — the safe default, since
 * wrongly promoting someone is worse than wrongly not.
 */
const SHEIKH: Record<string, string> = {
  "Maher Al Meaqli":
    "Imam of Masjid al-Haram since 2007; PhD, assistant professor at Umm al-Qura",
  "Saud Al-Shuraim":
    "Imam and khateeb of Masjid al-Haram; PhD in fiqh, professor and judge",
  "Yasser Al-Dosari":
    "Imam and khateeb of Masjid al-Haram, appointed 1441 AH",
  "Saad Al-Ghamdi":
    "Co-imam for taraweeh at Masjid an-Nabawi by royal decree, 2009; College of Sharia",
  "Mishary Alafasi":
    "Imam of Masjid Al-Kabir, Kuwait's state mosque; Islamic University of Madinah, ten qira'at",
  "Mohammed Siddiq Al-Minshawi":
    "Held the formal title Shaykh al-Maqari, the master-reciter title",
  "Abdulbasit Abdulsamad":
    "First president of Egypt's Reciters' Union; universal usage in the Egyptian tradition",
  "Ahmad Al-Ajmy":
    "BA Sharia, doctorate in Quranic interpretation; long-standing imam",
  "Hani Arrifai":
    "Islamic Studies, King Abdulaziz University; imam and khateeb; royal court reciter",
  // The weakest case of the ten, kept because he is universally addressed this
  // way: he is an imam and khateeb, but of a neighbourhood mosque, and his
  // graduate degree is in accounting rather than a religious discipline.
  "Abu Bakr Al Shatri":
    "Widely titled Sheikh; imam and khateeb of al-Furqan Mosque, Jeddah",
};

async function main() {
  const apply = process.argv.includes("--apply");

  const reciters = await prisma.reciter.findMany({ orderBy: { name: "asc" } });
  const taken = new Set(reciters.map((r) => r.name));

  let nameChanges = 0;
  let honorificChanges = 0;
  const blocked: string[] = [];

  console.log(
    `\n${apply ? "Applying" : "Dry run"} — ${reciters.length} reciters\n`,
  );

  for (const reciter of reciters) {
    const { name, stripped } = splitHonorific(reciter.name);
    // Only ever raises a default to Sheikh for the names in the table. Run
    // again (it says it is idempotent) it used to set every other reciter
    // back to Qari — a title chosen in the app, an "Other…" one, or one an
    // import read off a caption. A title someone gave is never written over.
    const honorific =
      SHEIKH[name] && (!reciter.honorific || reciter.honorific === DEFAULT_HONORIFIC)
        ? "Sheikh"
        : (reciter.honorific ?? DEFAULT_HONORIFIC);

    const renaming = name !== reciter.name;
    const retitling = honorific !== reciter.honorific;

    // The name column is unique; a rename onto an existing row would throw.
    if (renaming && taken.has(name)) {
      blocked.push(`${reciter.name} -> ${name} (a reciter by that name exists)`);
      continue;
    }

    if (!renaming && !retitling) {
      console.log(`  ·  ${reciter.name.padEnd(30)} ${reciter.honorific}`);
      continue;
    }

    const parts: string[] = [];
    if (renaming) parts.push(`name: "${reciter.name}" -> "${name}" (dropped ${stripped.join(" ")})`);
    if (retitling) parts.push(`honorific: ${reciter.honorific} -> ${honorific}`);

    console.log(`  ${apply ? "✎" : "→"}  ${name.padEnd(30)} ${parts.join("; ")}`);
    if (SHEIKH[name]) console.log(`       ${SHEIKH[name]}`);

    if (renaming) nameChanges++;
    if (retitling) honorificChanges++;

    if (apply) {
      await prisma.reciter.update({
        where: { id: reciter.id },
        data: { name, honorific },
      });
      taken.delete(reciter.name);
      taken.add(name);
    }
  }

  console.log(
    `\n${nameChanges} name(s) cleaned, ${honorificChanges} honorific(s) set.`,
  );
  for (const line of blocked) console.log(`  SKIPPED  ${line}`);
  if (!apply) console.log("Nothing written. Re-run with --apply.\n");
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
