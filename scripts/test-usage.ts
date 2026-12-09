// Usage counts (lib/usage-events.ts, lib/usage-store.ts, app/api/usage):
// totals for everyone at once, a fixed list of names, no account kept and
// nothing about listening (the owner, Dec 9 2026; CLAUDE.md, "The owner
// reads no one's listening"). Run: pnpm test:usage
import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { SESSION_COOKIE, createSessionToken } from "@/lib/auth";
import { USAGE_EVENTS, isUsageEvent, screenEvent, usageDay } from "@/lib/usage-events";
import { addUsage, flushUsage, readUsage } from "@/lib/usage-store";
import * as usageRoute from "../app/api/usage/route";

let failed = 0;
function check(label: string, ok: boolean, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"}  ${label}${ok || !detail ? "" : `  (${detail})`}`);
  if (!ok) failed++;
}

(async () => {
  console.log("=== the list ===");
  check("only listed names count", isUsageEvent("screen:home") && !isUsageEvent("al-kahf") && !isUsageEvent("__proto__") && !isUsageEvent(42));
  const names = Object.keys(USAGE_EVENTS);
  // Opening the player or a sheet is a tap; a play, what played, or how
  // long is not on the list and must never be.
  const aboutListening = names.filter((n) => /^(play|listen|track|clip|time)[:-]|:(play|plays|played|minutes|hours|track|clip)$/.test(n));
  check("nothing on the list is about playing or listening", aboutListening.length === 0, aboutListening.join(","));
  check("a reciter's page is the kind of page, never which",
    screenEvent("/reciter/abc123") === "screen:reciter" && screenEvent("/surah/18") === "screen:surah"
      && screenEvent("/library/pl_1") === "screen:playlist" && screenEvent("/") === "screen:home"
      && screenEvent("/account/settings") === "screen:settings" && screenEvent("/weird/place") === null);

  console.log("\n=== the table ===");
  const cols = await prisma.$queryRaw<{ column_name: string }[]>`SELECT column_name FROM information_schema.columns WHERE table_name = 'UsageCount'`;
  const fields = cols.map((c) => c.column_name).sort().join(",");
  check("UsageCount holds a day, a name and a count, nothing else", fields === "count,day,event", fields);

  console.log("\n=== counting ===");
  const day = "2099-12-31";
  const at = new Date("2100-01-01T05:00:00Z"); // still Dec 31 in Dallas
  check("a day is Dallas's day", usageDay(at) === day, usageDay(at));
  await prisma.usageCount.deleteMany({ where: { day } });
  const added = addUsage({ "screen:home": 2, "tap:player": 1, "Al-Kahf by Hani": 5, "screen:search": 9999, "screen:discover": -3, "screen:add": "x" }, at);
  check("unknown names, negatives and junk add nothing; one batch adds at most 50", added === 2 + 1 + 50, String(added));
  addUsage({ "screen:home": 1 }, at);
  await flushUsage();
  const rows = await prisma.usageCount.findMany({ where: { day }, orderBy: { event: "asc" } });
  check("written as daily totals", rows.map((r) => `${r.event}=${r.count}`).join(",") === "screen:home=3,screen:search=50,tap:player=1",
    rows.map((r) => `${r.event}=${r.count}`).join(","));
  addUsage({ "screen:home": 4 }, at);
  await flushUsage();
  check("a second write adds to the day's row", (await prisma.usageCount.findUnique({ where: { day_event: { day, event: "screen:home" } } }))?.count === 7);
  const totals = await readUsage(2, at);
  check("the Usage screen's totals read today and the week", totals.get("screen:home")?.today === 7 && totals.get("screen:home")?.week === 7);
  await prisma.usageCount.deleteMany({ where: { day } });

  console.log("\n=== the route ===");
  const post = (body: string, cookie?: string) =>
    usageRoute.POST(new Request("http://localhost:3000/api/usage", { method: "POST", body, headers: cookie ? { cookie } : {} }));
  check("nobody signed in: refused", (await post('{"screen:home":1}')).status === 401);
  const cookie = `${SESSION_COOKIE}=${encodeURIComponent(await createSessionToken("listener", "testusagenobody"))}`;
  check("a signed-in phone's batch is taken", (await post('{"screen:home":1}', cookie)).status === 204);
  await flushUsage();
  const today = usageDay();
  const before = (await prisma.usageCount.findUnique({ where: { day_event: { day: today, event: "screen:privacy" } } }))?.count ?? 0;
  const owner = `${SESSION_COOKIE}=${encodeURIComponent(await createSessionToken("admin", "owner"))}`;
  await post('{"screen:privacy":1}', owner);
  await flushUsage();
  const after = (await prisma.usageCount.findUnique({ where: { day_event: { day: today, event: "screen:privacy" } } }))?.count ?? 0;
  check("the owner's own taps are left out", after === before, `${before} → ${after}`);
  check("not JSON: refused", (await post("hello", cookie)).status === 400);
  check("a list: refused", (await post('["screen:home"]', cookie)).status === 400);
  check("too big: refused", (await post(JSON.stringify({ x: "y".repeat(9000) }), cookie)).status === 413);

  await prisma.$disconnect();
  console.log(failed ? `\n${failed} FAILING` : "\nall usage checks passed");
  process.exit(failed ? 1 : 0);
})();
