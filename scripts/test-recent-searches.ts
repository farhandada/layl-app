/**
 * Covers lib/recent-searches.ts — what the empty search screen shows.
 *
 * The failures worth catching here are all quiet ones. A snapshot that isn't
 * referentially stable re-renders forever under useSyncExternalStore rather
 * than erroring. A hydration that treats a failed fetch as "gone" empties the
 * list on exactly the flaky connection the list is most useful on. And a
 * deleted track left in place hands the player a URL that 404s, which reads
 * as a broken recording rather than as a stale row.
 *
 * Storage is stubbed rather than mocked away: the module is the real one, and
 * what it writes is checked as the JSON a phone would actually reload.
 */
import {
  MAX_RECENT_SEARCHES,
  clearRecentSearches,
  getRecentSearches,
  getServerRecentSearches,
  hydrateRecentSearches,
  readStoredRecentSearches,
  recordRecentSearch,
  setRecentSearches,
  subscribeRecentSearches,
  type RecentSearch,
} from "../lib/recent-searches";
import type { PlayerTrack, ReciterSummary } from "../lib/types";

// ---- a localStorage that behaves, and one that doesn't -------------------
type Store = { get: () => string | null; throws: boolean };

function installStorage(throws = false): Store {
  let value: string | null = null;
  const store: Store = { get: () => value, throws };
  const guard = () => {
    // Private browsing throws on access rather than returning null.
    if (store.throws) throw new Error("SecurityError: storage is unavailable");
  };
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: () => (guard(), value),
      setItem: (_k: string, v: string) => (guard(), void (value = v)),
      removeItem: () => (guard(), void (value = null)),
    },
  };
  return store;
}

// Installed before anything calls in: the module reads window lazily, so a
// static import is safe, but every call below needs it.
const storage = installStorage();

let fail = 0;
const check = (label: string, got: string, want: string) => {
  const ok = got === want;
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(46)} ${got}${ok ? "" : `   want: ${want}`}`);
};

// ---- fixtures ------------------------------------------------------------
const track = (id: string, title = id.toUpperCase()): PlayerTrack => ({
  id, title, audioUrl: `https://example.test/${id}.mp3`, coverUrl: null,
  durationSeconds: 600, surahName: null, surahNumber: null,
  ayahStart: null, ayahEnd: null, reciterId: "r1", reciterName: "Reciter One",
  reciterPhotoUrl: null, trimOffsetSeconds: null, loudnessLufs: null,
  truePeakDb: null, hasEdits: false, originalAudioUrl: null, editMap: null,
  detectionMethod: null, detectionConfidence: null, needsReview: false,
});
const reciter = (id: string, name = id.toUpperCase()): ReciterSummary => ({
  id, name, bio: null, photoUrl: null, trackCount: 3,
});
const asTrack = (t: PlayerTrack): RecentSearch => ({ kind: "track", id: t.id, track: t });
const asReciter = (r: ReciterSummary): RecentSearch => ({ kind: "reciter", id: r.id, reciter: r });

/** How the list reads, front first: "t:a r:b". */
const show = (list: RecentSearch[]) =>
  list.length ? list.map((e) => `${e.kind[0]}:${e.id}`).join(" ") : "(empty)";

function main() {
  console.log("=== order is press order, newest first ===");
  clearRecentSearches();
  check("nothing stored", show(getRecentSearches()), "(empty)");
  check("server render is always empty", show(getServerRecentSearches()), "(empty)");

  recordRecentSearch(asTrack(track("a")));
  check("one press", show(getRecentSearches()), "t:a");
  recordRecentSearch(asTrack(track("b")));
  recordRecentSearch(asReciter(reciter("x")));
  check("newest first, kinds mixed", show(getRecentSearches()), "r:x t:b t:a");

  // The behaviour the whole feature is: pressing something again moves it, and
  // never leaves a second copy behind.
  recordRecentSearch(asTrack(track("a")));
  check("re-press moves to front", show(getRecentSearches()), "t:a r:x t:b");
  check("  -> no duplicate", String(getRecentSearches().filter((e) => e.id === "a").length), "1");

  // A track and a reciter can share an id (they're separate tables), so dedupe
  // has to key on both — dropping the kind would let one evict the other.
  clearRecentSearches();
  recordRecentSearch(asTrack(track("same")));
  recordRecentSearch(asReciter(reciter("same")));
  check("same id, different kind", show(getRecentSearches()), "r:same t:same");

  console.log("\n=== the cap, so storage can't grow without bound ===");
  clearRecentSearches();
  for (let i = 1; i <= MAX_RECENT_SEARCHES + 4; i++) recordRecentSearch(asTrack(track(`t${i}`)));
  check("length is capped", String(getRecentSearches().length), String(MAX_RECENT_SEARCHES));
  check("front is the newest", getRecentSearches()[0].id, `t${MAX_RECENT_SEARCHES + 4}`);
  check("oldest fell off", String(getRecentSearches().some((e) => e.id === "t1")), "false");
  check("stored copy is capped too", String((JSON.parse(storage.get()!) as unknown[]).length), String(MAX_RECENT_SEARCHES));

  console.log("\n=== the snapshot useSyncExternalStore reads ===");
  // Referential stability is the contract: a fresh array per call re-renders
  // forever instead of failing, so nothing else would catch this.
  check("stable between calls", String(getRecentSearches() === getRecentSearches()), "true");
  const before = getRecentSearches();
  recordRecentSearch(asTrack(track("fresh")));
  check("new identity after a write", String(getRecentSearches() === before), "false");

  let notified = 0;
  const unsubscribe = subscribeRecentSearches(() => notified++);
  recordRecentSearch(asTrack(track("notify")));
  clearRecentSearches();
  check("subscriber heard both writes", String(notified), "2");
  unsubscribe();
  recordRecentSearch(asTrack(track("after")));
  check("silent once unsubscribed", String(notified), "2");

  console.log("\n=== what a reload reads back ===");
  clearRecentSearches();
  recordRecentSearch(asTrack(track("keep")));
  recordRecentSearch(asReciter(reciter("keeper")));
  check("same list after a cold start", show(readStoredRecentSearches()), "r:keeper t:keep");

  console.log("\n=== junk in storage must not take the list down ===");
  {
    const raw = JSON.parse(storage.get()!) as Record<string, unknown>[];
    // Entries written by an older PlayerTrack shape, alongside a good one.
    raw.push({ kind: "track", id: "noaudio", track: { id: "noaudio" } });
    raw.push({ kind: "reciter", id: "noname", reciter: { id: "noname" } });
    raw.push({ kind: "playlist", id: "unknown" });
    raw.push({ id: "shapeless" });
    setRecentSearchesRaw(JSON.stringify(raw));
    check("only readable entries survive", show(readStoredRecentSearches()), "r:keeper t:keep");

    setRecentSearchesRaw("{not json at all");
    check("corrupt JSON reads empty", show(readStoredRecentSearches()), "(empty)");

    setRecentSearchesRaw(JSON.stringify({ kind: "track" }));
    check("non-array reads empty", show(readStoredRecentSearches()), "(empty)");
  }

  console.log("\n=== hydration: correct, drop, and never empty on failure ===");
  {
    const stored: RecentSearch[] = [
      asTrack(track("t1", "Stale Title")),
      asReciter(reciter("r1", "Stale Name")),
      asTrack(track("gone")),
      asReciter(reciter("deleted")),
    ];

    const hydrated = hydrateRecentSearches(stored, {
      // The server knows t1 and r1, under names that have since changed.
      tracks: [track("t1", "Current Title")],
      reciters: [reciter("r1", "Current Name")],
    });
    check("order kept", show(hydrated), "t:t1 r:r1");
    check("deleted track dropped", String(hydrated.some((e) => e.id === "gone")), "false");
    check("deleted reciter dropped", String(hydrated.some((e) => e.id === "deleted")), "false");
    check("title corrected", (hydrated[0] as { track: PlayerTrack }).track.title, "Current Title");
    check("name corrected", (hydrated[1] as { reciter: ReciterSummary }).reciter.name, "Current Name");

    // The caller only hydrates on a response that arrived; this is the shape an
    // arrived-but-empty response has, and it does mean everything is gone.
    check("an empty response drops all", show(hydrateRecentSearches(stored, { tracks: [], reciters: [] })), "(empty)");
  }

  console.log("\n=== storage that throws (private browsing) ===");
  {
    installStorage(true);
    check("reads empty instead of throwing", show(readStoredRecentSearches()), "(empty)");
    // Whatever was in the store before is the list this session is holding;
    // the point is that a write that can't be persisted still shows up.
    setRecentSearches([]);
    recordRecentSearch(asTrack(track("session")));
    check("the session still works", show(getRecentSearches()), "t:session");
    check("nothing reached storage", String(readStoredRecentSearches().length), "0");
  }
}

// Writing raw JSON past the module, to stand in for what a previous version
// of the app left behind.
function setRecentSearchesRaw(json: string) {
  (globalThis as { window: { localStorage: { setItem: (k: string, v: string) => void } } })
    .window.localStorage.setItem("recitations:recent-searches", json);
}

main();

console.log(fail === 0 ? "\nAll checks passed." : `\n${fail} check(s) failed.`);
process.exit(fail === 0 ? 0 : 1);
