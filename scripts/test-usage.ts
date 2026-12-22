// Usage counts (lib/usage-events.ts, lib/usage-store.ts, app/api/usage):
// totals for everyone at once, a fixed list of names, no account kept and
// nothing about listening (the owner, Dec 9 2026; CLAUDE.md, "The owner
// reads no one's listening"). Run: pnpm test:usage
import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { SESSION_COOKIE, createSessionToken } from "@/lib/auth";
import { USAGE_EVENTS, isUsageEvent, screenEvent, slowPart, usageDay } from "@/lib/usage-events";
import { MAX_ERROR_LENGTH, describeError, errorScreen, scrubError } from "@/lib/page-error";
import { addErrors, addUsage, flushUsage, readErrors, readUsage } from "@/lib/usage-store";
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

  console.log("\n=== what broke ===");
  const kept: [string, string][] = [
    ["TypeError: undefined is not an object (evaluating 'a.current.play')", "TypeError: undefined is not an object (evaluating 'a.current.play')"],
    ["ChunkLoadError: Failed to load chunk /_next/static/chunks/18ceu6_4xi4c-.js from module 34731", "ChunkLoadError: Failed to load chunk 18ceu6_4xi4c-.js from module …"],
    ["AbortError: The operation was aborted.", "AbortError: The operation was aborted."],
  ];
  for (const [raw, want] of kept) check(`says what broke: ${want.slice(0, 50)}`, scrubError(raw) === want, scrubError(raw));
  // Planted: what someone was playing, who someone is, what they typed.
  const planted: [string, RegExp][] = [
    ["Failed to load https://pub-1.r2.dev/audio/maher/018.mp3?x=1", /maher|018|r2\.dev|mp3/],
    ["GET /api/files/reciters/hani-arrifai.jpg failed", /hani|reciters/],
    ["no route for /friend/cmx88m4to0000fpu3szf96t9c", /friend|cmx/],
    ["(/c/CXF8FKME) not found, nor 4NTZ-CEAN", /CXF8|4NTZ|CEAN/],
    ['Unexpected token, "Ishaaq K. wrote" is not valid JSON', /Ishaaq|wrote/],
    ["Unexpected token, “Ishaaq K.” and \"unclosed Ishaaq", /Ishaaq/],
    ["can't find 'Al-Kahf by Hani'", /Kahf|Hani/],
    ["لا يوجد الكهف here", /[\u0600-\u06ff]/],
    ["bad address someone@example.com", /someone|example/],
    ["account cmwuz86cv00029gu326ayo6f4 gone at 1766371234567", /cmwuz|17663/],
    ["blob:https://layl-app.duckdns.org/1f3e4b2a-0000 died", /layl|1f3e/],
  ];
  for (const [raw, leak] of planted) check(`takes out: ${raw.slice(0, 44)}`, !leak.test(scrubError(raw)), scrubError(raw));
  check("long text is cut", scrubError("a b ".repeat(500)).length <= MAX_ERROR_LENGTH);
  check("scrubbing twice changes nothing", [...kept, ...planted].every(([raw]) => scrubError(scrubError(raw)) === scrubError(raw)),
    [...kept, ...planted].map(([raw]) => scrubError(raw)).find((t) => scrubError(t) !== t));
  check("something thrown that isn't an error says only its type", describeError({ track: "Al-Kahf" }) === "not an error (object)", describeError({ track: "Al-Kahf" }));
  const thrown = Object.assign(new TypeError("x is null"), { stack: "f@https://layl-app.duckdns.org/_next/static/chunks/2j5z22ttjz7tq.js:1:6516\ng@https://evil.test/a.js:1:2" });
  check("where it broke is kept: Layl's own file, line and column", describeError(thrown) === "TypeError: x is null @ 2j5z22ttjz7tq.js:1:6516", describeError(thrown));
  check("the kind of screen, never which", errorScreen("/reciter/abc") === "reciter" && errorScreen("/friend/abc") === "other", errorScreen("/friend/abc"));
  const errorCols = await prisma.$queryRaw<{ column_name: string }[]>`SELECT column_name FROM information_schema.columns WHERE table_name = 'PageError'`;
  const errorFields = errorCols.map((c) => c.column_name).sort().join(",");
  check("PageError holds no account, phone or time", errorFields === "build,count,day,screen,text", errorFields);
  const line = { screen: "reciter", text: "TypeError: test only, https://x.test/018.mp3", n: 2 };
  check("nothing is kept before the policy's own day", addErrors([line], new Date("2026-12-21T20:00:00Z")) === 0);
  await prisma.pageError.deleteMany({ where: { day } });
  addErrors([line, { screen: "Al-Kahf", text: "TypeError: test two", n: 1 }, { screen: "home" }, "junk", null], at);
  await flushUsage();
  const errorRows = await prisma.pageError.findMany({ where: { day }, orderBy: { screen: "asc" } });
  check("scrubbed again on the server, an unknown screen is \"other\", junk dropped",
    errorRows.map((r) => `${r.screen}:${r.text}=${r.count}`).join(" | ") === "other:TypeError: test two=1 | reciter:TypeError: test only, …=2",
    errorRows.map((r) => `${r.screen}:${r.text}=${r.count}`).join(" | "));
  check("the Usage screen reads them", (await readErrors(1, at)).some((l) => l.text === "TypeError: test only, …" && l.n === 2));
  await prisma.pageError.deleteMany({ where: { day } });
  await prisma.pageError.create({ data: { day: "2026-01-01", screen: "home", build: "test", text: "old" } });
  addErrors([{ screen: "home", text: "TypeError: test only", n: 1 }], at);
  await flushUsage();
  check("gone after 30 days", (await prisma.pageError.count({ where: { day: "2026-01-01" } })) === 0);
  await prisma.pageError.deleteMany({ where: { day } });

  console.log("\n=== a slow load ===");
  check("says which part was slow",
    slowPart({ responseStart: 2600, domContentLoadedEventEnd: 3000, loadEventEnd: 3100 }) === "slow:answer" &&
    slowPart({ responseStart: 200, domContentLoadedEventEnd: 2900, loadEventEnd: 3100 }) === "slow:files" &&
    slowPart({ responseStart: 200, domContentLoadedEventEnd: 600, loadEventEnd: 4100 }) === "slow:pictures");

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
