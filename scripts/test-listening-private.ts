/**
 * No one's listening is shown to anyone else, the owner included — not as
 * theirs and, since Nov 25 2026, not as totals either.
 *
 * The owner, Nov 23 2026: what each person listens to should not show "for
 * them specifically". Then Nov 25: no Hilal, no Most listening, "I don't
 * really want to see the data … I want to protect users' data". The data
 * has to stay per account — a streak, a resume point, a history are each one
 * person's — so the roadblock is in what reads it: every read of a listening
 * table must be limited to the signed-in account's own rows. This reads the
 * source of app/, lib/ and components/ and fails on any read that isn't,
 * unless the file is in ALLOWED below with the reason it may.
 *
 * Static on purpose: a route walk (pnpm test:accounts) only proves the routes
 * it knows about; this catches the next screen someone writes. It flagged
 * lib/testers.ts's "N of 14 days · M min" until that came off the Testers
 * screen, which is the bar. Two snippets at the bottom are checked too, one
 * that must be flagged and one that must not, so a regex gone blind fails.
 *
 * A new file on the list needs a reason a person would accept, and nothing
 * on it may be drawn for the owner: a feature a listener chose (a circle
 * they joined), or sums that only move what the app recommends and are never
 * shown as figures. An owner screen of listening, totals or not, is the
 * thing this exists to stop.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(__dirname, "..");
const DIRS = ["app", "lib", "components"];
const SKIP = ["app/generated"];

const MODELS = [
  "trackState",
  "listenDay",
  "circleListenDay",
  "reciterListenDay",
  "trackListenMonth",
  "favorite",
  "playlist",
  "playlistTrack",
  "reciterFollow",
  "clipTaste",
  "clipThemeTaste",
  "juzHeard",
];
const RELATIONS = ["trackStates", "listenDays", "circleListenDays", "reciterListenDays", "trackListenMonths", "favorites", "playlists", "reciterFollows", "clipTastes", "clipThemeTastes", "juzHeard"];
const READS = ["findMany", "findFirst", "findUnique", "findFirstOrThrow", "findUniqueOrThrow", "groupBy", "aggregate", "count"];

/** file → models it may read across accounts, and why. */
const ALLOWED: Record<string, { models: string[]; why: string }> = {
  "lib/circles.ts": {
    models: ["circleListenDay"],
    why: "a circle's board: its members' minutes on the circles' day, read only for a viewer who is a member (lib/circles.ts)",
  },
  "lib/friends.ts": {
    models: ["listenDay"],
    why: "the Friends screen: each friend's streak, read only for the viewer's own friends whose profile is open, and only the streak leaves (lib/friends.ts; the gate itself is pnpm test:friends)",
  },
  "lib/queries.ts": {
    models: ["playlistTrack"],
    why: "counts tracks in the caller's own playlists (playlistId in their ids)",
  },
  "app/api/playlists/[id]/tracks/route.ts": {
    models: ["playlistTrack"],
    why: "reads a playlist's rows only after ownPlaylist() proved it is the caller's",
  },
  "app/api/tracks/[id]/split/route.ts": {
    models: ["playlistTrack", "favorite"],
    why: "owner's split copies each row onto the new tracks; nothing is returned",
  },
};

const callRe = new RegExp(`prisma\\.(${MODELS.join("|")})\\.(${READS.join("|")})\\(`, "g");
const relRe = new RegExp(`\\b(${RELATIONS.join("|")})\\s*:\\s*(\\{|true)`, "g");

/** The text of a call or object from `start` to its matching close, capped. */
function body(src: string, start: number): string {
  let depth = 0;
  for (let i = start; i < Math.min(src.length, start + 1500); i++) {
    const c = src[i];
    if (c === "(" || c === "{") depth++;
    else if (c === ")" || c === "}") {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  return src.slice(start, start + 1500);
}

/**
 * Own rows only: `accountId` as shorthand or set to a value, never to an
 * object (`{ in: ids }`, `{ not: … }`), which is what reaching across reads like.
 */
function scopedToOne(text: string): boolean {
  if (/accountId\s*:\s*\{/.test(text)) return false;
  // Grouping by account is a figure per person, whatever else it says: this
  // passed as "scoped" until Nov 24 2026 because it names accountId.
  if (/\bby\s*:\s*\[[^\]]*["']accountId["']/.test(text)) return false;
  return /\baccountId\b/.test(text);
}

type Hit = { file: string; line: number; model: string; text: string };

export function scan(file: string, src: string): Hit[] {
  const hits: Hit[] = [];
  const lineOf = (i: number) => src.slice(0, i).split("\n").length;
  for (const m of src.matchAll(callRe)) {
    const text = body(src, m.index! + m[0].length - 1);
    if (!scopedToOne(text)) hits.push({ file, line: lineOf(m.index!), model: m[1], text });
  }
  for (const m of src.matchAll(relRe)) {
    // A relation pulled in through include/select: `true` takes every
    // account's rows; an object must carry its own accountId.
    const text = m[2] === "true" ? m[0] : body(src, m.index! + m[0].length - 1);
    const model = m[1].replace(/s$/, "");
    // A type's field (`favorites: { trackId: string }[]`), not a query.
    if (/:\s*(string|number|boolean|Date)\b/.test(text) && !/\bwhere\b/.test(text)) continue;
    if (m[2] === "true" || !scopedToOne(text)) hits.push({ file, line: lineOf(m.index!), model, text });
  }
  return hits;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const rel = relative(ROOT, full);
    if (SKIP.some((s) => rel.startsWith(s))) continue;
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

let fail = 0;
const used = new Set<string>();
for (const full of DIRS.flatMap((d) => walk(join(ROOT, d)))) {
  const file = relative(ROOT, full);
  for (const hit of scan(file, readFileSync(full, "utf8"))) {
    const allowed = ALLOWED[file];
    if (allowed?.models.includes(hit.model)) {
      used.add(`${file}:${hit.model}`);
      continue;
    }
    fail++;
    console.log(`FAIL  ${file}:${hit.line}  reads ${hit.model} beyond the caller's own rows`);
    console.log(`      ${hit.text.replace(/\s+/g, " ").slice(0, 140)}`);
  }
}
for (const [file, { models, why }] of Object.entries(ALLOWED)) {
  for (const model of models) {
    const seen = used.has(`${file}:${model}`);
    console.log(`${seen ? "ok  " : "note"}  allowed  ${file} ${model}: ${why}${seen ? "" : "  (no longer read: take it off the list)"}`);
  }
}

// The detector itself.
const bad = `prisma.listenDay.findMany({ where: { accountId: { in: ids } } })`;
const badRel = `include: { trackStates: true }`;
const badGroup = `prisma.listenDay.groupBy({ by: ["accountId"], _sum: { secondsListened: true } })`;
const good = `prisma.trackState.findMany({ where: { accountId, playCount: { gt: 0 } } })`;
const controls: [string, string, boolean][] = [
  ["control: across accounts is flagged", bad, true],
  ["control: a relation taken whole is flagged", badRel, true],
  ["control: grouped by account is flagged", badGroup, true],
  ["control: own rows pass", good, false],
];
for (const [label, src, flagged] of controls) {
  const ok = scan("control", src).length > 0 === flagged;
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label}`);
}

console.log(fail ? `\n${fail} failed` : "\nall passed");
process.exit(fail ? 1 : 0);
