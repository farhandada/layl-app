/**
 * What Credits says about a recitation's source (lib/credits.ts): the right
 * platform, the link it opens, and "from m:ss" only where it is measured,
 * rounded down so the link never opens after the recitation has begun.
 * The links are real ones from production, Dec 10 2026.
 */
import { creditLine, describeSource, formatOpensAt, mushafPage, opensAtSeconds, platformOf, sourceSecondsAt } from "../lib/credits";

let fail = 0;
const check = (label: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(52)} ${JSON.stringify(got)}${ok ? "" : `   want: ${JSON.stringify(want)}`}`);
};
const credit = { channel: "Irving Masjid", postedAt: "2020-05-08T00:00:00.000Z", pageUrl: null, reachable: true };
const v2 = (segments: { start: number; end: number; keep: boolean }[]) => ({ version: 2, segments, sourceDurationSeconds: 200 });

console.log("=== platforms ===");
check("youtube watch", platformOf("https://www.youtube.com/watch?v=-2FxQeERZlU"), "youtube");
check("youtu.be", platformOf("https://youtu.be/l7vfky7lack"), "youtube");
check("instagram reel", platformOf("https://www.instagram.com/reel/DBccIbxJ51j/"), "instagram");
check("tiktok", platformOf("https://www.tiktok.com/@aaqib.i6/video/7591622671364902158"), "tiktok");
check("mp3quran file is the web", platformOf("https://server12.mp3quran.net/maher/004.mp3"), "web");

console.log("\n=== where a clip opens ===");
check("a split piece opens at its start", opensAtSeconds(440.2, null), 440);
check("rounded down, never late", opensAtSeconds(1974.76, null), 1974);
check("a Fatihah cut off the front is added", opensAtSeconds(100, v2([{ start: 0, end: 41.5, keep: false }, { start: 41.5, end: 200, keep: true }])), 141);
check("a cut in the middle changes nothing", opensAtSeconds(100, v2([{ start: 0, end: 50, keep: true }, { start: 50, end: 60, keep: false }, { start: 60, end: 200, keep: true }])), 100);
check("v1 trimStart counts too", opensAtSeconds(0, { version: 1, trimStart: 12.9, trimEnd: null, cuts: [], sourceDurationSeconds: 200 }), 12);
check("no edits, whole video", opensAtSeconds(0, null), 0);

console.log("\n=== the row ===");
const clip = describeSource({ sourceUrl: "https://www.youtube.com/watch?v=-2FxQeERZlU", sourceStartSeconds: 440.2, editMap: null }, credit);
check("clip: opens at 7:20", [clip?.href, clip?.opensAt, clip && formatOpensAt(clip.opensAt!)], ["https://www.youtube.com/watch?v=-2FxQeERZlU&t=440s", 440, "7:20"]);
check("clip: who and where", [clip?.who, clip?.where, clip?.postedAt], ["Irving Masjid", "YouTube", "2020-05-08T00:00:00.000Z"]);
const whole = describeSource({ sourceUrl: "https://www.youtube.com/watch?v=572sxplSoXY", sourceStartSeconds: 0, editMap: null }, null);
check("whole video, no channel yet: platform alone", [whole?.who, whole?.href, whole?.opensAt], [null, "https://www.youtube.com/watch?v=572sxplSoXY", null]);
const short = describeSource({ sourceUrl: "https://youtube.com/shorts/l7vfky7lack", sourceStartSeconds: 30, editMap: null }, null);
check("a short takes no start", short?.href, "https://youtube.com/shorts/l7vfky7lack");
const reel = describeSource({ sourceUrl: "https://www.instagram.com/reel/DBccIbxJ51j/", sourceStartSeconds: 12, editMap: null }, { ...credit, channel: "Tajweed Institute" });
check("instagram: no start, the post", [reel?.where, reel?.href, reel?.opensAt], ["Instagram", "https://www.instagram.com/reel/DBccIbxJ51j/", null]);
const gone = describeSource({ sourceUrl: "https://www.youtube.com/watch?v=-2FxQeERZlU", sourceStartSeconds: 440, editMap: null }, { ...credit, reachable: false });
check("a deleted video: named, nothing to open", [gone?.who, gone?.href, gone?.opensAt], ["Irving Masjid", null, null]);
const mushaf = describeSource({ sourceUrl: "https://server12.mp3quran.net/maher/004.mp3", sourceStartSeconds: 0, editMap: null }, { channel: null, postedAt: null, pageUrl: "https://mp3quran.net/eng/maher", reachable: true });
check("mushaf: the site and its page", [mushaf?.who, mushaf?.where, mushaf?.href], ["mp3quran.net", "Full mushaf", "https://mp3quran.net/eng/maher"]);
const unchecked = describeSource({ sourceUrl: "https://archive.org/download/AbdulMajidRahman/001Al-fatiha.mp3", sourceStartSeconds: 0, editMap: null }, null);
check("mushaf, page not checked yet: the file itself", [unchecked?.who, unchecked?.href], ["archive.org", "https://archive.org/download/AbdulMajidRahman/001Al-fatiha.mp3"]);
check("quran central", describeSource({ sourceUrl: "https://podcasts.qurancentral.com/sajjad-gul/018.mp3", sourceStartSeconds: 0, editMap: null }, null)?.who, "Quran Central");
check("a sent file has no source", describeSource({ sourceUrl: null, sourceStartSeconds: 0, editMap: null }, null), null);
check("an upload key has no source", describeSource({ sourceUrl: "upload:abc", sourceStartSeconds: 0, editMap: null }, null), null);

console.log("\n=== a Discover passage opens where it starts ===");
// The passage's start is in edited time; the source time is the stored
// audio's start plus the edited time put back where the cuts were.
check("no edits: start plus the moment", sourceSecondsAt(440.2, null, 600, 95.9), 536);
check("a Fatihah cut off the front is added back", sourceSecondsAt(100, v2([{ start: 0, end: 41.5, keep: false }, { start: 41.5, end: 200, keep: true }]), 200, 10), 151);
check("past a cut in the middle, the cut is added back", sourceSecondsAt(0, v2([{ start: 0, end: 50, keep: true }, { start: 50, end: 60, keep: false }, { start: 60, end: 200, keep: true }]), 200, 70), 80);
check("before that cut, nothing added", sourceSecondsAt(0, v2([{ start: 0, end: 50, keep: true }, { start: 50, end: 60, keep: false }, { start: 60, end: 200, keep: true }]), 200, 40), 40);
const passage = describeSource({ sourceUrl: "https://www.youtube.com/watch?v=-2FxQeERZlU", sourceStartSeconds: 440.2, editMap: null, durationSeconds: 600 }, credit, 95.9);
check("passage link opens at its moment", [passage?.opensAt, passage?.href], [536, "https://www.youtube.com/watch?v=-2FxQeERZlU&t=536s"]);
const reelPassage = describeSource({ sourceUrl: "https://www.instagram.com/reel/DBccIbxJ51j/", sourceStartSeconds: 0, editMap: null, durationSeconds: 60 }, credit, 20);
check("a reel passage opens whole", [reelPassage?.opensAt, reelPassage?.href], [null, "https://www.instagram.com/reel/DBccIbxJ51j/"]);

console.log("\n=== the line under the reciter ===");
check("names who posted it", creditLine(clip!, "Ahmed Ali"), "Irving Masjid on YouTube");
check("the reciter's own channel: platform alone", creditLine({ ...clip!, who: "Hassan Saleh" }, "Hassan Saleh"), "YouTube");
check("own channel, spelled with a dash", creditLine({ ...clip!, who: "hassan-saleh" }, "Hassan Saleh"), "YouTube");
check("no account fetched: platform alone", creditLine(whole!, "Hassan Saleh"), "YouTube");
check("a reel names its account", creditLine(reel!, "Abdullah Abualnaja"), "Tajweed Institute on Instagram");
check("a mushaf is its site", creditLine(mushaf!, "Maher Al-Muaiqly"), "mp3quran.net");

console.log("\n=== mushaf pages ===");
check("mp3quran", mushafPage("https://server12.mp3quran.net/maher/004.mp3"), "https://mp3quran.net/eng/maher");
check("mp3quran cdn names the reciter second", mushafPage("https://cdn.mp3quran.net/audio/hassan-saleh/r1/007.mp3"), "https://mp3quran.net/eng/hassan-saleh");
check("archive.org", mushafPage("https://archive.org/download/AbdulMajidRahman/001Al-fatiha.mp3"), "https://archive.org/details/AbdulMajidRahman");
check("quran central", mushafPage("https://podcasts.qurancentral.com/sajjad-gul/018.mp3"), "https://qurancentral.com/audio/sajjad-gul/");
check("youtube has none", mushafPage("https://www.youtube.com/watch?v=x"), null);

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
