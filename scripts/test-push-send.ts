/**
 * Every notification kind, sent for real (lib/push.ts sendDueReminders)
 * into a stand-in push service over HTTPS, decrypted there and read back.
 * `pnpm test:push` holds the rules; this holds the sender: that each switch
 * is honoured, each kind goes once, the words are the ones the rules
 * write, and the tap opens where it should.
 *
 * **It writes to the database** — two throwaway accounts, a reciter, a
 * recitation, a circle and a subscription, all deleted afterwards whether it
 * passes or throws. It refuses to run if any other subscription exists,
 * since a pass sends to every phone in the table.
 */
import "dotenv/config";
import { createServer } from "node:https";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createECDH, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import webpush from "web-push";
import { prisma } from "@/lib/prisma";
import { sendDueReminders } from "@/lib/push";

const ece = createRequire(require.resolve("web-push"))("http_ece") as {
  decrypt: (buf: Buffer, opts: { version: string; privateKey: ReturnType<typeof createECDH>; authSecret: string }) => Buffer;
};

let failures = 0;
function check(label: string, ok: boolean, detail = "") {
  if (ok) console.log(`ok    ${label}`);
  else {
    failures++;
    console.error(`FAIL  ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

// ---- the stand-in push service -------------------------------------------------
const dir = mkdtempSync(join(tmpdir(), "push-send-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=localhost", "-days", "1",
  "-keyout", join(dir, "key.pem"), "-out", join(dir, "cert.pem")], { stdio: "ignore" });
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

const ecdh = createECDH("prime256v1");
ecdh.generateKeys();
const authSecret = randomBytes(16).toString("base64url");
type Got = { title: string; body: string; url: string; tag: string };
let received: Got[] = [];
const server = createServer({ key: readFileSync(join(dir, "key.pem")), cert: readFileSync(join(dir, "cert.pem")) }, (req, res) => {
  const chunks: Buffer[] = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const plain = ece.decrypt(Buffer.concat(chunks), { version: "aes128gcm", privateKey: ecdh, authSecret });
    received.push(JSON.parse(plain.toString()));
    res.writeHead(201).end();
  });
});

const vapid = webpush.generateVAPIDKeys();
process.env.VAPID_PUBLIC_KEY = vapid.publicKey;
process.env.VAPID_PRIVATE_KEY = vapid.privateKey;
process.env.VAPID_SUBJECT = "https://example.test";

/** A pass at this moment; returns what arrived. */
/** A day's listening as a report writes it: the phone's day and the circles' (lib/listen-days.ts). */
async function listened(data: { accountId: string; date: string; secondsListened: number; goalSeconds: number }) {
  await prisma.listenDay.create({ data });
  await prisma.circleListenDay.create({ data });
}

async function pass(at: Date): Promise<Got[]> {
  received = [];
  const sent = await sendDueReminders(at);
  await new Promise((r) => setTimeout(r, 50));
  if (sent !== received.length) check(`sender's count matches what arrived (${sent})`, false, `${received.length} arrived`);
  return received;
}
const has = (got: Got[], tag: string) => got.find((g) => g.tag === tag);

const ZONE = "America/Chicago";
const tag = `push-send-${Date.now()}`;
const ids = { me: "", friend: "", reciter: "", track: "", circle: "", endpoint: "" };

async function main() {
  const others = await prisma.pushSubscription.count();
  if (others > 0) throw new Error(`${others} subscription(s) already in this database; a pass would send to them`);

  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  ids.endpoint = `https://127.0.0.1:${port}/${tag}`;

  // Sunday Nov 29 2026, 7 PM in Chicago.
  const sunday7pm = new Date("2026-11-30T01:00:00Z");
  const today = "2026-11-29";

  const me = await prisma.account.create({ data: { name: "Throwaway Me", inviteCode: `${tag}-a` } });
  const friend = await prisma.account.create({ data: { name: "Throwaway Ahmad", inviteCode: `${tag}-b` } });
  ids.me = me.id;
  ids.friend = friend.id;
  const reciter = await prisma.reciter.create({ data: { name: `Throwaway Reciter ${tag}` } });
  ids.reciter = reciter.id;
  const track = await prisma.track.create({
    data: {
      reciterId: reciter.id,
      title: "Al-Mulk",
      surahName: "Al-Mulk",
      surahNumber: 67,
      audioUrl: `https://example.test/${tag}.mp3`,
      sourceUrl: `https://example.test/${tag}`,
      durationSeconds: 600,
      publishedAt: new Date(sunday7pm.getTime() - 45 * 60_000),
    },
  });
  ids.track = track.id;
  await prisma.reciterFollow.create({ data: { accountId: me.id, reciterId: reciter.id } });
  // Partway through, two days ago.
  await prisma.trackState.create({
    data: { accountId: me.id, trackId: track.id, resumePositionSeconds: 240, lastPlayedAt: new Date(sunday7pm.getTime() - 2 * 86_400_000) },
  });
  // The week that ended yesterday, Sunday to Saturday: six days met, last
  // Sunday among them. Today's 3 of 5 minutes is next week's, so the seven
  // days ending today would read "1 h · 5 of 7 days".
  for (const [date, seconds] of [["2026-11-22", 600], ["2026-11-23", 900], ["2026-11-24", 400], ["2026-11-25", 300], ["2026-11-27", 1200], ["2026-11-28", 600], [today, 180]] as const) {
    await listened({ accountId: me.id, date, secondsListened: seconds, goalSeconds: 300 });
  }
  await prisma.reciterListenDay.create({ data: { accountId: me.id, date: "2026-11-27", reciterId: reciter.id, secondsListened: 1200 } });
  const circle = await prisma.circle.create({
    data: { name: "Brothers", code: `${tag}-c`.slice(0, 20), createdById: me.id, members: { create: [{ accountId: me.id }, { accountId: friend.id }] } },
  });
  ids.circle = circle.id;

  const p256dh = ecdh.getPublicKey().toString("base64url");
  await prisma.pushSubscription.create({
    data: {
      accountId: me.id, endpoint: ids.endpoint, p256dh, auth: authSecret, timeZone: ZONE, remindAt: 21 * 60 - 1,
      kahf: true, followed: true, circles: true, weekly: true,
      followedSeenAt: new Date(sunday7pm.getTime() - 86_400_000),
    },
  });

  // ---- 1: Sunday 7 PM --------------------------------------------------------
  let got = await pass(sunday7pm);
  check("7 PM, reminder at 8:59 PM: no streak reminder yet", !has(got, "streak"));
  const weekly = has(got, "weekly");
  check("weekly summary", weekly?.title === "Your week" && weekly?.body === "1 h 7 min · 6 of 7 days", JSON.stringify(weekly));
  check("Sunday's one turn is the week's: new recitations wait", !has(got, "followed") && got.length === 1, JSON.stringify(got));

  // ---- 2: 9:05 PM, the friend has passed -------------------------------------
  await listened({ accountId: friend.id, date: today, secondsListened: 34 * 60, goalSeconds: 300 });
  got = await pass(new Date("2026-11-30T03:05:00Z"));
  const streak = has(got, "streak");
  check(
    "streak reminder: the streak and the goal",
    /^Don't lose your \d+-day streak$/.test(streak?.title ?? "") && streak?.body === "Listen for 5 minutes today.",
    JSON.stringify(streak),
  );
  check("the turn is spent: the pass in the circle isn't told, only the reminder", got.length === 1, JSON.stringify(got));

  // ---- 3: 9:10 PM: once each --------------------------------------------------
  got = await pass(new Date("2026-11-30T03:10:00Z"));
  check("third pass sends nothing", got.length === 0, JSON.stringify(got));

  // ---- 3a: the same evening, the phone in London and the day kept on Chicago ----
  // (lib/day-zone.ts). Goal unmet, nothing sent yet: 9:05 PM in London is 3
  // PM at home and too early; 9:10 PM at home is ten past three there.
  const homeZone = (dayZone: string | null) => prisma.account.update({ where: { id: me.id }, data: { dayZone } });
  const phone = (timeZone: string) => prisma.pushSubscription.update({ where: { endpoint: ids.endpoint }, data: { timeZone, lastSentOn: null } });
  await homeZone(ZONE);
  await phone("Europe/London");
  got = await pass(new Date("2026-11-29T21:05:00Z"));
  check("abroad, day kept at home: nothing at 9 PM there", !has(got, "streak"), JSON.stringify(got));
  got = await pass(new Date("2026-11-30T03:10:00Z"));
  check("…the reminder comes at 9 PM at home", !!has(got, "streak"), JSON.stringify(got));
  await homeZone(null);
  await phone(ZONE);
  await prisma.pushSubscription.update({ where: { endpoint: ids.endpoint }, data: { lastSentOn: today } });

  // ---- 3b: Monday, a free day ---------------------------------------------------
  // 10 AM: Sunday's new recitation, which lost its turn, is told now.
  await listened({ accountId: me.id, date: "2026-11-30", secondsListened: 180, goalSeconds: 300 });
  got = await pass(new Date("2026-11-30T16:00:00Z"));
  const followed = has(got, "followed");
  check("Monday: new from a reciter followed", followed?.title === `New from ${reciter.name}` && followed?.body === "Al-Mulk", JSON.stringify(followed));
  check("…opens that reciter", followed?.url === `/reciter/${reciter.id}`);
  check("…and nothing else", got.length === 1, JSON.stringify(got));
  // 2 PM: the friend listens; I have too, and Monday's turn is spent besides.
  await listened({ accountId: friend.id, date: "2026-11-30", secondsListened: 20 * 60, goalSeconds: 300 });
  await prisma.pushSubscription.update({ where: { endpoint: ids.endpoint }, data: { remindAt: null } });
  got = await pass(new Date("2026-11-30T20:00:00Z"));
  check("Monday's turn is spent: a pass isn't told", got.length === 0, JSON.stringify(got));
  // Tuesday: nobody has listened, then the friend does and I haven't.
  got = await pass(new Date("2026-12-01T16:00:00Z"));
  check("circles: nobody has listened, nothing is told", got.length === 0, JSON.stringify(got));
  await listened({ accountId: friend.id, date: "2026-12-01", secondsListened: 34 * 60, goalSeconds: 300 });
  got = await pass(new Date("2026-12-01T20:00:00Z"));
  const passed = has(got, "circle");
  check("circle: the other one listened", passed?.title === "Throwaway Ahmad listened today" && passed?.body === "Join them in Brothers.", JSON.stringify(passed));
  check("…opens the board", passed?.url === `/circles/${circle.id}`);

  // ---- 4: Friday, Al-Kahf off then on -----------------------------------------
  await prisma.pushSubscription.update({ where: { endpoint: ids.endpoint }, data: { remindAt: null, kahf: false } });
  const friday2pm = new Date("2026-12-04T20:00:00Z");
  got = await pass(friday2pm);
  check("Al-Kahf switched off: not sent", !has(got, "kahf") && got.length === 0, JSON.stringify(got));
  await prisma.pushSubscription.update({ where: { endpoint: ids.endpoint }, data: { kahf: true } });
  got = await pass(new Date(friday2pm.getTime() + 5 * 60_000));
  check("Al-Kahf switched on: sent", has(got, "kahf")?.url === "/surah/18", JSON.stringify(got));
  check("streak reminder off: not sent", !has(got, "streak"));

  // ---- 5: new from, at night and in a burst ------------------------------------
  await prisma.pushSubscription.update({ where: { endpoint: ids.endpoint }, data: { followedSentOn: null } });
  const late = new Date("2026-12-05T05:00:00Z"); // Friday 11 PM
  await prisma.track.update({ where: { id: track.id }, data: { publishedAt: new Date(late.getTime() - 60 * 60_000) } });
  got = await pass(late);
  check("11 PM: new recitation waits for the morning", !has(got, "followed"));
  got = await pass(new Date("2026-12-05T15:00:00Z")); // Saturday 9 AM
  check("9 AM: told", has(got, "followed")?.body === "Al-Mulk");

  // ---- 6: a Friday with both due: the turn is held for Al-Kahf ------------------
  await prisma.pushSubscription.update({ where: { endpoint: ids.endpoint }, data: { followedSentOn: null } });
  const friday10am = new Date("2026-12-11T16:00:00Z");
  await prisma.track.update({ where: { id: track.id }, data: { publishedAt: new Date(friday10am.getTime() - 60 * 60_000) } });
  got = await pass(friday10am);
  check("Friday 10 AM, Al-Kahf still to come: new recitation held", got.length === 0, JSON.stringify(got));
  got = await pass(new Date("2026-12-11T19:05:00Z")); // 1:05 PM
  check("1:05 PM: Al-Kahf alone", got.length === 1 && has(got, "kahf")?.title === "Did you recite Al-Kahf yet?", JSON.stringify(got));
  got = await pass(new Date("2026-12-11T21:00:00Z")); // 3 PM
  check("3 PM: nothing more that day", got.length === 0, JSON.stringify(got));
  got = await pass(new Date("2026-12-12T16:00:00Z")); // Saturday 10 AM
  check("Saturday: the held recitation is told", got.length === 1 && has(got, "followed")?.body === "Al-Mulk", JSON.stringify(got));

  // ---- 7: the morning after a miss, and that evening ------------------------------
  // Wednesday Mar 10 2027; five days to Monday, Tuesday missed.
  await prisma.listenDay.deleteMany({ where: { accountId: me.id } });
  for (const date of ["2027-03-04", "2027-03-05", "2027-03-06", "2027-03-07", "2027-03-08"]) {
    await listened({ accountId: me.id, date, secondsListened: 400, goalSeconds: 300 });
  }
  const sub = { where: { endpoint: ids.endpoint } };
  await prisma.pushSubscription.update({ ...sub, data: { remindAt: 21 * 60, followedSentOn: null } });
  await prisma.track.update({ where: { id: track.id }, data: { publishedAt: new Date("2027-03-10T10:00:00Z") } });
  got = await pass(new Date("2027-03-10T14:59:00Z"));
  check("8:59 AM: too early to restore", !has(got, "streak"), JSON.stringify(got));
  got = await pass(new Date("2027-03-10T15:00:00Z"));
  check(
    "9 AM: restore your streak, and it is the day's one turn",
    got.length === 1 && got[0].title === "Restore your 5-day streak" && got[0].body === "Listen for 10 minutes today." && got[0].url === "/#streak",
    JSON.stringify(got),
  );
  got = await pass(new Date("2027-03-10T15:05:00Z"));
  check("…once", got.length === 0, JSON.stringify(got));
  // Tapped, and six of the ten minutes in: past the goal, not yet the double.
  await prisma.listenDay.create({ data: { accountId: me.id, date: "2027-03-10", secondsListened: 360, goalSeconds: 300, restoring: true } });
  got = await pass(new Date("2027-03-11T03:00:00Z"));
  check("9 PM, restoring: what is left of the double", got.length === 1 && got[0].title === "Restore your 5-day streak" && got[0].body === "Listen for 4 more minutes today.", JSON.stringify(got));
  // The next miss: already tapped by 9 AM, so the morning says nothing.
  await prisma.listenDay.updateMany({ where: { accountId: me.id, date: "2027-03-10" }, data: { restoring: true } });
  await prisma.pushSubscription.update({ ...sub, data: { restoreSentOn: null, lastSentOn: null, followedSentOn: "2027-03-10" } });
  got = await pass(new Date("2027-03-10T15:10:00Z"));
  check("already tapped: no morning notification", got.length === 0, JSON.stringify(got));
  await prisma.listenDay.updateMany({ where: { accountId: me.id, date: "2027-03-10" }, data: { secondsListened: 600 } });
  got = await pass(new Date("2027-03-11T03:00:00Z"));
  check("the double reached: no reminder", got.length === 0, JSON.stringify(got));
}

async function cleanup() {
  server.close();
  if (ids.endpoint) await prisma.pushSubscription.deleteMany({ where: { endpoint: ids.endpoint } });
  if (ids.circle) await prisma.circle.deleteMany({ where: { id: ids.circle } });
  if (ids.track) await prisma.track.deleteMany({ where: { id: ids.track } });
  if (ids.reciter) await prisma.reciter.deleteMany({ where: { id: ids.reciter } });
  const accounts = [ids.me, ids.friend].filter(Boolean);
  if (accounts.length) await prisma.account.deleteMany({ where: { id: { in: accounts } } });
  const left = await prisma.account.count({ where: { inviteCode: { startsWith: tag } } });
  check("throwaway rows deleted", left === 0);
}

main()
  .catch((err) => {
    failures++;
    console.error("FAIL  threw:", err);
  })
  .finally(async () => {
    await cleanup().catch((err) => console.error("cleanup failed", err));
    await prisma.$disconnect();
    if (failures) {
      console.error(`\n${failures} check(s) failed`);
      process.exit(1);
    }
    console.log("\nall push-send checks passed");
  });
