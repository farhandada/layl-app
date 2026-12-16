/**
 * The reciter bookmark (lib/reciter-place.ts): the one after the last you
 * finished, or the one you left partway, in the reciter's own order.
 *
 *   pnpm test:reciter-place
 */
import { placeIn } from "../lib/reciter-place";

let failed = 0;
function check(label: string, ok: boolean, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(56)} ${detail}`);
}

const list = [{ id: "tin" }, { id: "ahzab-35" }, { id: "ahzab-37" }, { id: "isra" }];

const none = placeIn(list, null);
check("never played this reciter: no bookmark", none === null);

const afterFinished = placeIn(list, { trackId: "ahzab-35", finished: true, atSeconds: 0 });
check("finished one: the next in the list", afterFinished?.track.id === "ahzab-37" && afterFinished.startAt === 0 && afterFinished.after?.id === "ahzab-35", afterFinished?.track.id);

const partway = placeIn(list, { trackId: "ahzab-35", finished: false, atSeconds: 95 });
check("left partway: that one, from where you stopped", partway?.track.id === "ahzab-35" && partway.startAt === 95 && partway.partway && partway.after === null);

const started = placeIn(list, { trackId: "isra", finished: false, atSeconds: 0 });
check("only started: that one again, from the top", started?.track.id === "isra" && started.startAt === 0 && !started.partway);

const end = placeIn(list, { trackId: "isra", finished: true, atSeconds: 0 });
check("finished the last: nothing after it", end === null);

const gone = placeIn(list, { trackId: "unpublished", finished: true, atSeconds: 0 });
check("last played isn't on the page: no bookmark", gone === null);

check("index is the row's place in the list", afterFinished?.index === 2, String(afterFinished?.index));

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall passed");
