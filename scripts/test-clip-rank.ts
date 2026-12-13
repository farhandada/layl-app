/**
 * Whose voice Discover plays next (lib/clip-rank.ts), as the listeners the
 * owner's picks of Dec 13 2026 describe, each written out by hand:
 *
 *   pnpm test:clip-rank
 *
 * On the ranking before it (lib/clips.ts `tasteWeight`, a quarter at worst,
 * 30% familiar) the swiped-past, the liked-share and the six-weeks checks
 * could not pass: a reciter swiped past five hundred times still came up a
 * quarter as often, and nothing was ever forgotten.
 */
import {
  affinity,
  afterListen,
  creditOf,
  FADE_FLOOR,
  isLiked,
  likedPlaces,
  likedShare,
  likedWeight,
  NO_TASTE,
  otherWeight,
  stayed,
  tasteAt,
  type Taste,
} from "../lib/clip-rank";

let failed = 0;
const check = (label: string, ok: boolean, detail: string | number = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(64)} ${detail}`);
};
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 13);
const none = creditOf({ follows: false, hearts: 0, outsideSeconds: 0 });
const listens = (seconds: number[], length = 90, from: Taste = NO_TASTE, at = T0) =>
  seconds.reduce((t, s) => afterListen(t, s, length, at), from);

// Staying, by how long.
check("under 5s is a swipe past", stayed(4.9, 90) === 0);
check("a minute of a three-minute passage is a full listen", stayed(60, 180) === 1);
check("a short passage heard whole is a full listen", stayed(38, 38) === 1);
check("half a minute is half", Math.abs(stayed(30, 120) - 0.5) < 1e-9);
check("a passage that never sounded says nothing", listens([0]).pass === 0 && listens([0]).stay === 0);

// Someone new: nobody liked, every reciter the same turn.
check("someone new has no liked share", likedShare(0, 28) === 0);
check("a reciter never heard has a full turn", otherWeight(NO_TASTE, none) === 1);
check("a new person's page is all the even draw", likedPlaces(8, 0, 0.7).every((x) => !x));

// The friend: swipes past a reciter three times.
const once = listens([2]);
const twice = listens([2, 2]);
const thrice = listens([2, 2, 2]);
check("one quick swipe: a third of a turn", Math.abs(otherWeight(once, none) - 1 / 3) < 0.01, otherWeight(once, none).toFixed(3));
check("two: an eighth", Math.abs(otherWeight(twice, none) - 0.125) < 0.01, otherWeight(twice, none).toFixed(3));
check("three: nearly gone, at the floor", otherWeight(thrice, none) === FADE_FLOOR, otherWeight(thrice, none));
check("fifty: still the floor, never hidden", otherWeight(listens(Array(50).fill(1)), none) === FADE_FLOOR);
// "Once in a long while": 28 reciters, nobody liked, 27 at a full turn.
const oneIn = (27 + FADE_FLOOR) / FADE_FLOOR;
check("…which is a slide in a few hundred, not thousands", oneIn > 150 && oneIn < 400, `1 in ${Math.round(oneIn)}`);
// Six weeks on, back near a fair turn.
const later = otherWeight(tasteAt(thrice, T0 + 42 * DAY), none);
check("six weeks later: over half a turn again", later > 0.5 && later < 1, later.toFixed(2));
const muchLater = otherWeight(tasteAt(thrice, T0 + 90 * DAY), none);
check("three months later: most of a turn", muchLater > 0.8, muchLater.toFixed(2));
// A real listen ends the run at once.
const forgiven = afterListen(thrice, 50, 90, T0);
check("one real listen ends the run of swipes", forgiven.quickRun === 0 && otherWeight(forgiven, none) > 0.6, otherWeight(forgiven, none).toFixed(2));

// One visit told in two parts (the app left 20s in, the passage finished
// on coming back) is one listen to the end, not one and a third.
const inParts = afterListen(afterListen(NO_TASTE, 20, 90, T0), 90, 90, T0, 20);
check("a visit reported twice counts once", Math.abs(inParts.stay - 1) < 1e-9 && inParts.pass === 0, inParts.stay.toFixed(2));
check("…and a repeat of the same report adds nothing", afterListen(inParts, 90, 90, T0, 90).stay === inParts.stay);

// Middling listens are listening: never below a stranger.
const middling = listens(Array(10).fill(25));
check("25s on each of ten passages beats a stranger", affinity(middling, none) > 0.5, affinity(middling, none).toFixed(2));
check("…and makes the reciter liked", isLiked(middling, none));

// Liking.
check("two passages listened through: liked", isLiked(listens([90, 90]), none));
check("one is not yet", !isLiked(listens([90]), none));
check("two listened to four days ago: liked still", isLiked(tasteAt(listens([90, 90]), T0 + 4 * DAY), none));
check("a follow alone: liked", isLiked(NO_TASTE, creditOf({ follows: true, hearts: 0, outsideSeconds: 0 })));
check("a heart alone: liked", isLiked(NO_TASTE, creditOf({ follows: false, hearts: 1, outsideSeconds: 0 })));
check("twenty minutes outside Discover: liked", isLiked(NO_TASTE, creditOf({ follows: false, hearts: 0, outsideSeconds: 1200 })));
check("five minutes outside is not", !isLiked(NO_TASTE, creditOf({ follows: false, hearts: 0, outsideSeconds: 300 })));
check("followed but swiped past twice running: out of the liked share", !isLiked(twice, creditOf({ follows: true, hearts: 0, outsideSeconds: 0 })));

// Flicking through: every reciter quick-swiped once, three evenings running.
const favourite = listens([90, 90, 90, 90, 90, 90]);
const flicked = listens([1], 90, listens([1], 90, listens([1], 90, favourite, T0 + DAY), T0 + 2 * DAY), T0 + 3 * DAY);
check("three flicks past a favourite: liked again after one listen", isLiked(afterListen(flicked, 60, 90, T0 + 4 * DAY), none));
check("…and still more for than against", affinity(flicked, none) >= 0.6, affinity(flicked, none).toFixed(2));

// The liked share grows with how many are liked.
check("one liked: about 1 in 4", likedShare(1, 27) === 0.25);
check("two: half", likedShare(2, 26) === 0.5);
check("three or more: 7 in 10", Math.abs(likedShare(3, 25) - 0.7) < 1e-9 && Math.abs(likedShare(12, 16) - 0.7) < 1e-9);
check("only liked reciters to draw from: all of it", likedShare(4, 0) === 1);
// Dealt by place: exact over many pages, whatever each page's luck.
let places = 0;
const pages = 1000;
for (let i = 0; i < pages; i++) places += likedPlaces(8, 0.7, (i * 0.618034) % 1).filter(Boolean).length;
check("7 in 10 places over a thousand pages", Math.abs(places / (pages * 8) - 0.7) < 0.005, (places / (pages * 8)).toFixed(3));
const perPage = likedPlaces(8, 0.7, 0.3).filter(Boolean).length;
check("a page of 8 holds 5 or 6 liked", perPage === 5 || perPage === 6, perPage);

// Among liked reciters the better liked comes up more.
check("a favourite outweighs one just liked", likedWeight(favourite, none) > likedWeight(listens([90, 90]), none));

// Recent counts more.
const month = tasteAt(favourite, T0 + 30 * DAY);
check("a month halves what was noticed", Math.abs(month.stay - 3) < 1e-9, month.stay.toFixed(2));
check("liked last month, liked still", isLiked(month, none));
check("liked half a year ago and not since: a stranger again", !isLiked(tasteAt(favourite, T0 + 180 * DAY), none));

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
