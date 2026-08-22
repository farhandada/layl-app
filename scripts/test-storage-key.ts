/**
 * Covers publicUrl() / storageKeyFor() — the two halves of the storage-URL
 * round trip in lib/storage.ts.
 *
 * Worth its own test because the pair is an inverse that nothing else checks,
 * and because the failure mode is silent. storageKeyFor returning null does
 * not throw: a delete simply doesn't delete, leaving an object the quota
 * counts and no row references. That is the exact shape of leak CLAUDE.md's
 * testing discipline says to look for, and it would only ever surface as the
 * bucket mysteriously filling.
 *
 * The R2_PUBLIC_BASE_URL cases are the new ones. Serving audio straight from
 * R2 is what keeps a free GCE instance inside its 1GB/month egress, and before
 * this the direct URLs it produces round-tripped to null.
 */
process.env.STORAGE_DRIVER = "r2";

const BASE = "https://cdn.example.test";

let failures = 0;

function check(label: string, actual: unknown, expected: unknown) {
  const ok = actual === expected;
  if (!ok) failures++;
  const mark = ok ? "ok  " : "FAIL";
  console.log(`  ${mark} ${label}`);
  if (!ok) console.log(`         expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

async function main() {
  const { publicUrl, storageKeyFor } = await import("../lib/storage");

  const keys = [
    "audio/818846e0-a77a-4853-8f41-6c71e0e96de9.mp3",
    "audio/93d5abab-14f1-457f-816c-c1bfe06d175b-original.mp3",
    "staging/6f1c2b7e-0d3a-4f11-9a52-7c8e1d4b2a90.m4a",
    "reciters/abdul-basit.jpg",
  ];

  // ---------------------------------------------------------------- proxied
  // How every one of the 1143 existing tracks is stored. Must keep working
  // after the switch, because the database ends up holding both shapes.
  console.log("\nproxied /api/files URLs (the shape already in the database)");
  delete process.env.R2_PUBLIC_BASE_URL;
  for (const key of keys) {
    check(`round trip ${key}`, storageKeyFor(publicUrl(key)), key);
  }
  check("publicUrl shape", publicUrl(keys[0]), `/api/files/${keys[0]}`);

  // -------------------------------------------------------------- direct R2
  console.log("\ndirect R2 URLs (R2_PUBLIC_BASE_URL set)");
  process.env.R2_PUBLIC_BASE_URL = BASE;
  for (const key of keys) {
    check(`round trip ${key}`, storageKeyFor(publicUrl(key)), key);
  }
  check("publicUrl shape", publicUrl(keys[0]), `${BASE}/${keys[0]}`);

  // A proxied URL must still resolve while the base is set — that mixture is
  // the steady state, not a transitional one.
  check(
    "legacy proxied URL still resolves with base set",
    storageKeyFor(`/api/files/${keys[0]}`),
    keys[0],
  );

  console.log("\ntrailing slash on the base is normalised");
  process.env.R2_PUBLIC_BASE_URL = `${BASE}///`;
  check("round trip survives trailing slashes", storageKeyFor(publicUrl(keys[0])), keys[0]);
  check("no leading slash left on the key", storageKeyFor(`${BASE}/${keys[0]}`), keys[0]);

  // ------------------------------------------------------------- not ours
  // The seeder writes upstream links for ~1140 tracks. Claiming one would make
  // a delete try to remove somebody else's file from our bucket.
  console.log("\nURLs that are not ours must stay null");
  process.env.R2_PUBLIC_BASE_URL = BASE;
  check(
    "upstream mp3quran link",
    storageKeyFor("https://server8.mp3quran.net/afs/001.mp3"),
    null,
  );
  check("null", storageKeyFor(null), null);
  check("undefined", storageKeyFor(undefined), null);
  check("empty string", storageKeyFor(""), null);
  check("unrelated absolute URL", storageKeyFor("https://example.org/audio/x.mp3"), null);

  // The reason the match is on `${base}/` and not on `base`: a bare prefix
  // test would hand a lookalike host's path back as one of our keys.
  console.log("\nlookalike hosts must not match");
  check(
    "suffixed domain",
    storageKeyFor("https://cdn.example.test.evil.example/audio/x.mp3"),
    null,
  );
  check(
    "no path boundary",
    storageKeyFor("https://cdn.example.testX/audio/x.mp3"),
    null,
  );
  check("the base itself, no key", storageKeyFor(BASE), null);

  console.log(
    failures === 0
      ? "\nall storage-key cases passed\n"
      : `\n${failures} storage-key case(s) FAILED\n`,
  );
  process.exit(failures === 0 ? 0 : 1);
}

main();
