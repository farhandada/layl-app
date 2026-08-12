-- Titles for reciters that already exist, so deployed databases get them too.
--
-- The honorific column shipped in 20260801170000 with a DEFAULT of 'Qari', and
-- the titles were only ever applied by `pnpm reciters:honorifics` — a local
-- script. Production was seeded straight from mp3quran.net and so had every
-- reciter, including the imams of the Haram, sitting at the default. That is a
-- data problem, not a code one, which is why the fix has to travel as a
-- migration: the container runs `prisma migrate deploy` before `pnpm start`.
--
-- The list and the reasoning behind it live in scripts/backfill-honorifics.ts.
-- Kept in both places deliberately: the script stays the place the research is
-- recorded and re-runnable, this file is the one-time catch-up for rows that
-- already exist. If the list changes later, this migration is history and must
-- not be edited — write a new one.

-- 1. Move leading titles out of the name.
--
-- The seed stores the name mp3quran.net returns, and one of them is literally
-- "Shaik Abu Bakr Al Shatri". A title inside the name breaks sorting, the A-Z
-- index and autofill matching, and would read "Sheikh Shaik Abu Bakr Al Shatri"
-- once the title below is applied.
--
-- This mirrors splitHonorific() in lib/honorifics.ts: the same title words, and
-- the same refusal to treat a bare article as one, so the "Al" in "Al Shatri"
-- survives while the "Ash-" in "Ash-Shaykh" does not. Two properties make it
-- safe to run over every row: each stripped token must be followed by
-- whitespace, so the last word can never be consumed and a name can never end
-- up empty; and the NOT EXISTS guard skips any rename that would collide with
-- the unique index on name, exactly as the script's `taken` check does.
UPDATE "Reciter" AS r
SET name = c.cleaned
FROM (
  SELECT
    id,
    regexp_replace(
      name,
      '^(?:\s*(?:(?:al|ash|as|el|ul)[-'']?)?(?:qari|qaari|qaree|quari|kari|kaari|sheikh|shaikh|shaykh|sheik|shiekh|shaik|shayk|sheh|ustadh|ustaz|ustadth|ustad|hafiz|hafidh|haafidh|hafith|mufti|maulana|molana|moulana|mawlana|mullah|imam|imaam|dr|doctor|prof|professor)\.?\s+)+',
      '',
      'i'
    ) AS cleaned
  FROM "Reciter"
) AS c
WHERE r.id = c.id
  AND r.name <> c.cleaned
  AND NOT EXISTS (
    SELECT 1 FROM "Reciter" AS other
    WHERE other.name = c.cleaned AND other.id <> r.id
  );

-- 2. Promote the researched ten, keyed on the now-clean name.
--
-- Only ever promotes. The script sets every unlisted reciter back to 'Qari',
-- which is right for a tool you re-run against your own library, but wrong for
-- a migration: it would silently demote anyone promoted by hand in the admin UI
-- before this deploy. Absent from this list simply means unchanged, and a new
-- reciter still starts at the column default of 'Qari'.
UPDATE "Reciter"
SET honorific = 'Sheikh'
WHERE name IN (
  'Maher Al Meaqli',            -- Imam of Masjid al-Haram since 2007
  'Saud Al-Shuraim',            -- Imam and khateeb of Masjid al-Haram
  'Yasser Al-Dosari',           -- Imam and khateeb of Masjid al-Haram
  'Saad Al-Ghamdi',             -- Taraweeh co-imam at Masjid an-Nabawi
  'Mishary Alafasi',            -- Imam of Masjid Al-Kabir, Kuwait
  'Mohammed Siddiq Al-Minshawi',-- Held the title Shaykh al-Maqari
  'Abdulbasit Abdulsamad',      -- First president of Egypt's Reciters' Union
  'Ahmad Al-Ajmy',              -- Doctorate in Quranic interpretation; imam
  'Hani Arrifai',               -- Imam and khateeb; royal court reciter
  'Abu Bakr Al Shatri'          -- Imam and khateeb of al-Furqan Mosque, Jeddah
);
