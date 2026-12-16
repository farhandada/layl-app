/**
 * Every way a tester's link can go, from the paste to "Added".
 *
 *   pnpm test:link-requests
 *
 * Two halves. **The paste** is pure (lib/link-read.ts): what a phone's Share
 * sheet really hands over, and everything that is not one video on a site
 * the import reads. **The rows** run the real code against the local
 * database (lib/link-requests.ts, the two routes): who sees what, the day's
 * five, the same link from two people, a draft that must say nothing, a
 * publish, an unpublish, a decline, a split import, a link Layl already had.
 *
 * **The files** are the same for a recording of the tester's own: the
 * limits, the wait, the owner's tap with a reciter, the job's ending either
 * way, and every path on which a waiting file must leave storage.
 *
 * Makes three throwaway testers, one throwaway reciter and its tracks (fake
 * YouTube ids no video has), and deletes them whether it passes or not.
 */
import "dotenv/config";

import { prisma } from "@/lib/prisma";
import { createSessionToken, SESSION_COOKIE } from "@/lib/auth";
import { createTester } from "@/lib/testers";
import { validateSourceUrl } from "@/lib/extract";
import { declineLabel, linkLabel, LINKS_PER_DAY, MAX_PASTE_LENGTH, readLink, sentAgo } from "@/lib/link-read";
import { mayPostUnattended, postIfClean } from "@/lib/tester-post";
import { cleanReciterName, likelyReciters, sameReciter } from "@/lib/tester-reciter";
import {
  addedText,
  addFile,
  confirmFile,
  declineLink,
  dropFilesOf,
  FILE_WAIT_DAYS,
  myLinks,
  openRequests,
  readTesterReciter,
  sendLink,
  settleFiles,
  signFile,
  tellAdded,
} from "@/lib/link-requests";
import { FILES_PER_DAY, TESTER_MAX_FILE_BYTES } from "@/lib/link-read";
import { STAGED_KEY, stagedKeyIsReferenced } from "@/lib/staged-upload";
import { objectSize, putObject } from "@/lib/storage";
import * as files from "../app/api/link-requests/file/route";
import * as removeMe from "../app/api/account/delete/route";
import * as mine from "../app/api/link-requests/route";
import * as owners from "../app/api/admin/link-requests/route";
import * as published from "../app/api/worker/published/route";
import { WORKER_KEY_HEADER, workerKey } from "@/lib/worker-key";

let failures = 0;
function check(label: string, ok: boolean, detail = "") {
  if (ok) console.log(`ok    ${label}`);
  else {
    failures++;
    console.error(`FAIL  ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

const yt = (id: string) => `https://www.youtube.com/watch?v=${id}`;
// Eleven characters like a real id, and no video's.
const ID = (n: number) => `zzLAYLtst${String(n).padStart(2, "0")}`;

function paste() {
  console.log("=== the paste ===");
  const url = (t: unknown) => {
    const r = readLink(t);
    return r.ok ? r.url : `refused: ${r.error}`;
  };
  const is = (label: string, text: unknown, want: string) => check(label, url(text) === want, url(text));
  const refused = (label: string, text: unknown, why: string) => check(label, url(text) === `refused: ${why}`, url(text));

  refused("nothing", "", "Paste a link");
  refused("only spaces", "   \n ", "Paste a link");
  refused("not text at all", { text: 1 }, "Paste a link");
  refused("words with no link", "surah yasin by mishary", "That isn't a link");
  refused("a script address", "javascript:alert(1)", "That isn't a link");

  const V = yt("dQw4w9WgXcQ");
  is("YouTube, as copied from the app", "https://youtu.be/dQw4w9WgXcQ?si=AbCdEf123", V);
  is("YouTube watch with a time and a share tag", "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s&si=x", V);
  is("YouTube Shorts", "https://youtube.com/shorts/dQw4w9WgXcQ?feature=share", V);
  is("YouTube on a phone's browser", "https://m.youtube.com/watch?v=dQw4w9WgXcQ", V);
  is("no https:// (Safari's bar)", "youtube.com/watch?v=dQw4w9WgXcQ", V);
  is("capitals", "HTTPS://WWW.YOUTUBE.COM/watch?v=dQw4w9WgXcQ", V);
  is("a video inside a playlist is that video", "https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabc", V);
  is("a sentence around it", "listen to this!! https://youtu.be/dQw4w9WgXcQ so beautiful", V);
  is("a share tag glued on with a second question mark", "https://www.youtube.com/watch?v=dQw4w9WgXcQ?si=abc", V);
  is("a full stop after it", "https://youtu.be/dQw4w9WgXcQ.", V);
  is("spaces and a newline around it", "  \nhttps://youtu.be/dQw4w9WgXcQ\n", V);
  refused("a YouTube channel", "https://www.youtube.com/@SomeReciter", "Paste one video's link");
  refused("a YouTube playlist", "https://www.youtube.com/playlist?list=PLabc123", "Paste one video's link");
  refused("YouTube's front page", "youtube.com", "Paste one video's link");

  const R = "https://www.instagram.com/reel/DWT22AyCXxT/";
  is("Instagram reel with its share tag", "https://www.instagram.com/reel/DWT22AyCXxT/?igsh=MWQ1ZGUxMzBkMA==", R);
  is("Instagram /reels/", "https://www.instagram.com/reels/DWT22AyCXxT/", R);
  is("Instagram post", "https://instagram.com/p/DWT22AyCXxT/", R);
  is("Instagram, under a username", "https://www.instagram.com/some.reciter/reel/DWT22AyCXxT/", R);
  refused("an Instagram profile", "https://www.instagram.com/some.reciter/", "Paste a reel's link, not a profile");
  // Dec 15 2026: the app's share addresses are read, and resolved by the
  // server (sendLink, below); a tester's friend was refused one.
  const share = (label: string, text: string, want: string) => {
    const r = readLink(text);
    check(label, r.ok && r.share === true && r.url === want, JSON.stringify(r));
  };
  share("Instagram's share address", "https://www.instagram.com/share/reel/BAbCdEfGh?igsh=x", "https://www.instagram.com/share/reel/BAbCdEfGh");
  share("Instagram's share address for a post", "https://www.instagram.com/share/p/BAbCdEfGh/", "https://www.instagram.com/share/p/BAbCdEfGh");
  share("Instagram's bare share address", "https://www.instagram.com/share/BAbCdEfGh", "https://www.instagram.com/share/BAbCdEfGh");
  refused("Instagram's /share/ with nothing after it", "https://www.instagram.com/share/", "Paste a reel's link, not a profile");
  is("a caption naming the reciter's handle before the link", "Check out this reel by @some.qari https://www.instagram.com/reel/DWT22AyCXxT/?igsh=abc", R);
  is("a handle with a dot after the link too", "https://www.instagram.com/reel/DWT22AyCXxT/ via @qari.official", R);
  is("an address in angle brackets", "<https://www.instagram.com/reel/DWT22AyCXxT/>", R);
  is("an invisible direction mark in front (iOS copy)", "\u200ehttps://www.instagram.com/reel/DWT22AyCXxT/", R);
  is("Instagram /tv/", "https://www.instagram.com/tv/DWT22AyCXxT/", R);
  refused("an Instagram sound's page", "https://www.instagram.com/reels/audio/1234567/", "Paste a reel's link, not a profile");
  refused("an Instagram story", "https://www.instagram.com/stories/some.qari/3512345678901234567/", "Paste a reel's link, not a profile");

  is("TikTok", "https://www.tiktok.com/@reciter.x/video/7301234567890123456?_t=8abc&_r=1", "https://www.tiktok.com/@reciter.x/video/7301234567890123456");
  is("TikTok's short link", "https://vm.tiktok.com/ZMabc12Xy/", "https://vm.tiktok.com/ZMabc12Xy/");
  is("TikTok's other short link (vt., outside the US)", "https://vt.tiktok.com/ZSabc123x/", "https://vt.tiktok.com/ZSabc123x/");
  is("TikTok's /t/ link without www.", "tiktok.com/t/ZTabc123/", "https://www.tiktok.com/t/ZTabc123/");
  is("TikTok shared with its caption", "Surah Ar-Rahman 🤍 #quran https://www.tiktok.com/t/ZTabc123/", "https://www.tiktok.com/t/ZTabc123/");
  refused("a TikTok photo post", "https://www.tiktok.com/@reciter.x/photo/7301234567890123456", "Paste one video's link");
  refused("a TikTok profile", "https://www.tiktok.com/@reciter.x", "Paste one video's link");

  const SITES = "YouTube, Instagram or TikTok links only";
  refused("Facebook", "https://www.facebook.com/watch/?v=123456", SITES);
  refused("Spotify", "https://open.spotify.com/track/abc", SITES);
  refused("a site dressed as YouTube", "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ", SITES);
  refused("another site carrying a YouTube link inside", "https://evil.example/?u=https://youtu.be/dQw4w9WgXcQ", SITES);
  check("a paste past the limit is read only up to it", !readLink("x ".repeat(MAX_PASTE_LENGTH) + V).ok);

  // What the owner's import stores on the recitation is validateSourceUrl of
  // the address Requests hands it (lib/import-pipeline.ts). "Added" is an
  // exact match on that, so the two must be one string for every kind of link.
  for (const sample of [
    "https://youtu.be/dQw4w9WgXcQ?si=AbCdEf123",
    "https://youtube.com/shorts/dQw4w9WgXcQ?feature=share",
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ?si=abc",
    "https://www.instagram.com/some.reciter/reel/DWT22AyCXxT/?igsh=x",
    "https://instagram.com/p/DWT22AyCXxT/",
    "https://www.tiktok.com/@reciter.x/video/7301234567890123456?_t=8abc&_r=1",
    "https://vm.tiktok.com/ZMabc12Xy/",
    "https://www.tiktok.com/t/ZTabc12Xy/",
  ]) {
    const read = readLink(sample);
    check(`the import files ${sample.slice(8, 40)}… under the address that was sent`, read.ok && validateSourceUrl(read.url) === read.url, read.ok ? `${read.url} → ${validateSourceUrl(read.url)}` : read.error);
  }

  check("a row shows the address without its scheme", linkLabel(R) === "instagram.com/reel/DWT22AyCXxT", linkLabel(R));
  check("a decline says why", declineLabel("not_quran") === "Not added · Not Qur'an recitation");
  check("a reason nobody wrote reads as none", declineLabel("because") === "Not added" && declineLabel(null) === "Not added");
  check("one recitation is named", addedText(["Al-Mulk · X"]).body === "Al-Mulk · X" && addedText(["Al-Mulk · X"]).title === "Your link is in Layl");
  check("several are counted", addedText(["a", "b"]).title === "2 of your links are in Layl");
}

const cookie = async (id: string) => `${SESSION_COOKIE}=${encodeURIComponent(await createSessionToken("listener", id))}`;
const ownerCookie = async () => `${SESSION_COOKIE}=${encodeURIComponent(await createSessionToken("admin"))}`;
const req = (path: string, method: string, who: string | null, body?: unknown) =>
  new Request(`http://localhost${path}`, {
    method,
    headers: { "content-type": "application/json", ...(who ? { cookie: who } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

async function rows() {
  console.log("\n=== the rows ===");
  const [a, b, c] = await Promise.all(["A", "B", "C"].map((n) => createTester(`test-link-requests ${n}`)));
  const reciter = await prisma.reciter.create({ data: { name: "Zz test-link-requests" } });
  const track = (n: number, data: Record<string, unknown> = {}) =>
    prisma.track.create({
      data: {
        reciterId: reciter.id,
        title: `Zz link ${n}`,
        audioUrl: `/api/files/zz-link-${n}-${Date.now()}.mp3`,
        sourceUrl: yt(ID(n)),
        durationSeconds: 60,
        ...data,
      },
    });
  const of = async (id: string) => (await myLinks(id)).map((l) => `${l.label}=${l.state}`).join(", ");
  const one = async (id: string, n: number) => (await myLinks(id)).find((l) => l.label.endsWith(ID(n)));

  try {
    // -- sending
    const first = await sendLink(a.id, `https://youtu.be/${ID(1)}?si=abc`);
    check("A sends a link", first.ok && first.note === null);
    const l1 = await one(a.id, 1);
    check("…and it reads In line, Sent today", l1?.state === "line" && l1.line === "Sent today" && l1.track === null, JSON.stringify(l1));
    const again = await sendLink(a.id, yt(ID(1)) + "&t=10s");
    check("the same video in another spelling is the same link", again.ok && again.note === "Already in your links" && (await myLinks(a.id)).length === 1, await of(a.id));
    const twoAtOnce = await Promise.all([sendLink(c.id, yt(ID(9))), sendLink(c.id, yt(ID(9)))]);
    check("two taps of Send make one row", twoAtOnce.every((r) => r.ok) && (await myLinks(c.id)).length === 1);
    // An Instagram /share/ address is filed under the reel it leads to
    // (resolved by Instagram; here by a stand-in, so nothing leaves the Mac).
    const REEL = "https://www.instagram.com/reel/ZzLaylShr01/";
    const leadsTo: Record<string, string | null> = {
      "https://www.instagram.com/share/reel/BAzzOne": `${REEL}?igsh=x`,
      "https://www.instagram.com/share/BAzzTwo": "https://www.instagram.com/p/ZzLaylShr01/",
      "https://www.instagram.com/share/reel/BAzzGone": null,
      "https://www.instagram.com/share/reel/BAzzProfile": "https://www.instagram.com/some.qari/",
    };
    const asked: string[] = [];
    const resolver = async (u: string) => (asked.push(u), leadsTo[u] ?? null);
    const viaShare = await sendLink(c.id, "https://www.instagram.com/share/reel/BAzzOne?igsh=abc", {}, new Date(), resolver);
    const stored = await prisma.linkRequest.findFirst({ where: { accountId: c.id, sourceUrl: REEL }, select: { id: true } });
    check("a share address is sent, filed under its reel", viaShare.ok && stored !== null, JSON.stringify(viaShare));
    const sameReel = await sendLink(c.id, "https://www.instagram.com/share/BAzzTwo", {}, new Date(), resolver);
    check("another share of the same reel is the same link", sameReel.ok && sameReel.note === "Already in your links", JSON.stringify(sameReel));
    const cBefore = (await myLinks(c.id)).length;
    const gone = await sendLink(c.id, "https://www.instagram.com/share/reel/BAzzGone", {}, new Date(), resolver);
    const toProfile = await sendLink(c.id, "https://www.instagram.com/share/reel/BAzzProfile", {}, new Date(), resolver);
    check(
      "a share Instagram won't explain, or that leads to no reel, is refused and nothing is kept",
      !gone.ok && gone.error === "Open the reel and copy its own link" && !toProfile.ok && (await myLinks(c.id)).length === cBefore,
      JSON.stringify([gone, toProfile]),
    );
    await sendLink(c.id, yt(ID(9)), {}, new Date(), resolver);
    check("Instagram is asked only about share addresses", asked.length === 4, asked.join(" "));
    const bad = await sendLink(a.id, "https://www.facebook.com/watch/?v=1");
    check("a link from elsewhere is refused and nothing is kept", !bad.ok && bad.status === 400 && (await myLinks(a.id)).length === 1);

    const bSame = await sendLink(b.id, yt(ID(1)));
    check("B sends the same video and has their own row", bSame.ok && bSame.note === null && (await myLinks(b.id)).length === 1);
    check("A doesn't see B's, nor B A's", (await myLinks(a.id)).length === 1 && (await myLinks(c.id)).every((l) => !l.label.endsWith(ID(1))));
    const open1 = (await openRequests()).find((r) => r.sourceUrl === yt(ID(1)));
    check("the owner sees one request, from both", open1?.names.join("+") === `${a.name}+${b.name}` && open1.progress === null, JSON.stringify(open1));

    // What the owner's row says beside the address (Dec 14 2026): the site
    // by name and how long it has waited, read when the list is.
    const later = (await openRequests(new Date(Date.now() + 3 * 3_600_000))).find((r) => r.sourceUrl === yt(ID(1)));
    check("…with its site by name and how long it has waited", open1?.site === "YouTube" && open1.sent === "1 min" && later?.sent === "3 h", `${open1?.site} ${open1?.sent} ${later?.sent}`);
    check(
      "waiting reads in whole minutes, hours, days",
      [0, 59 * 60_000, 60 * 60_000, 23.9 * 3_600_000, 49 * 3_600_000].map((ms) => sentAgo(0, ms)).join(",") === "1 min,59 min,1 h,23 h,2 d",
    );

    // -- the routes
    const anon = await mine.POST(req("/api/link-requests", "POST", null, { text: yt(ID(2)) }));
    check("nobody signed in can't send", anon.status === 401);
    const viaRoute = await mine.POST(req("/api/link-requests", "POST", await cookie(a.id), { text: `look ${yt(ID(2))}` }));
    const sent = (await viaRoute.json()) as { links: { label: string }[]; note: string | null };
    check("the route sends and answers with the list", viaRoute.status === 200 && sent.links.length === 2 && sent.note === null, JSON.stringify(sent).slice(0, 200));
    const noBody = await mine.POST(req("/api/link-requests", "POST", await cookie(a.id)));
    check("a request with no body is refused, not crashed", noBody.status === 400);
    const peek = await owners.GET(req("/api/admin/link-requests", "GET", await cookie(a.id)));
    check("a tester can't read the owner's Requests", peek.status === 403);
    const strike = await owners.POST(req("/api/admin/link-requests", "POST", await cookie(a.id), { sourceUrl: yt(ID(1)) }));
    check("…nor decline anyone's link", strike.status === 403 && (await one(b.id, 1))?.state === "line");

    // -- a draft says nothing; a publish says Added
    const t1 = await track(1);
    check("a draft with that link reads Waiting for a look, never Added", (await one(a.id, 1))?.state === "waiting");
    check("…and the owner is shown it is in drafts", (await openRequests()).find((r) => r.sourceUrl === yt(ID(1)))?.progress === "draft");
    check("nobody is told about a draft", (await tellAdded()) === 0 && (await prisma.linkRequest.count({ where: { sourceUrl: yt(ID(1)), notifiedAt: { not: null } } })) === 0);
    await prisma.track.update({ where: { id: t1.id }, data: { publishedAt: new Date() } });
    const added = await one(a.id, 1);
    check("published: A's reads Added, with the recitation to play", added?.state === "added" && added.track?.id === t1.id, JSON.stringify(added).slice(0, 160));
    check("…and so does B's", (await one(b.id, 1))?.state === "added");
    check("…and it has left the owner's Requests", !(await openRequests()).some((r) => r.sourceUrl === yt(ID(1))));
    await tellAdded();
    const told = await prisma.linkRequest.count({ where: { sourceUrl: yt(ID(1)), notifiedAt: { not: null } } });
    check("both are marked told", told === 2, `${told}`);
    const before = await prisma.linkRequest.findMany({ where: { sourceUrl: yt(ID(1)) }, select: { notifiedAt: true } });
    await tellAdded();
    const after = await prisma.linkRequest.findMany({ where: { sourceUrl: yt(ID(1)) }, select: { notifiedAt: true } });
    check("…once: a second pass tells no one again", JSON.stringify(before) === JSON.stringify(after));

    await prisma.track.update({ where: { id: t1.id }, data: { publishedAt: null } });
    check("unpublished again: it stops saying Added by itself", (await one(a.id, 1))?.state === "waiting");
    await prisma.track.update({ where: { id: t1.id }, data: { publishedAt: new Date() } });

    // -- a split import answers with its first piece
    await track(3, { sourceStartSeconds: 300, publishedAt: new Date(), title: "Zz link 3 second" });
    const t3 = await track(3, { sourceStartSeconds: 0, publishedAt: new Date(), title: "Zz link 3 first" });
    const had = await sendLink(a.id, yt(ID(3)));
    check("a link Layl already has says so", had.ok && had.note === "Already in Layl");
    check("…reads Added at once, on the first piece of a split", (await one(a.id, 3))?.track?.id === t3.id);
    check("…and is never notified about", (await tellAdded()) === 0 && (await prisma.linkRequest.findFirst({ where: { accountId: a.id, sourceUrl: yt(ID(3)) } }))?.notifiedAt?.getTime() === 0);

    // -- declining
    const declined = await owners.POST(req("/api/admin/link-requests", "POST", await ownerCookie(), { sourceUrl: yt(ID(2)), reason: "not_quran" }));
    check("the owner declines a link", declined.status === 200, `${declined.status}`);
    const no = await one(a.id, 2);
    check("…and A reads why", no?.state === "declined" && no.line === "Not added · Not Qur'an recitation", JSON.stringify(no));
    check("…sending it again doesn't reopen it", (await sendLink(a.id, yt(ID(2)))).ok && (await one(a.id, 2))?.state === "declined");
    await declineLink(yt(ID(9)), "made-up");
    check("a reason nobody wrote is kept as none", (await one(c.id, 9))?.line === "Not added");
    await track(2, { publishedAt: new Date() });
    check("added later after all: the recitation outranks the decline", (await one(a.id, 2))?.state === "added");

    // -- an import of it that failed
    await sendLink(b.id, yt(ID(4)));
    await prisma.importJob.create({ data: { sourceUrl: yt(ID(4)), status: "failed", error: "This isn't Qur'an recitation." } });
    const failed = (await openRequests()).find((r) => r.sourceUrl === yt(ID(4)));
    check("the owner sees a failed import and its reason on the request", failed?.progress === "failed" && failed.error === "This isn't Qur'an recitation.");

    // -- the day's five
    const fresh = await createTester("test-link-requests D");
    try {
      const sends = [];
      for (let i = 0; i < LINKS_PER_DAY; i++) sends.push(await sendLink(fresh.id, yt(ID(20 + i))));
      check(`${LINKS_PER_DAY} in a day go through`, sends.every((s) => s.ok));
      const sixth = await sendLink(fresh.id, yt(ID(30)));
      check("the next is refused, with the reason", !sixth.ok && sixth.status === 429 && /5 links a day/.test(sixth.error), JSON.stringify(sixth));
      const free = await sendLink(fresh.id, yt(ID(3)));
      check("…but a link Layl already has still goes", free.ok && free.note === "Already in Layl");
      check("…and one sent before is still just 'already'", (await sendLink(fresh.id, yt(ID(20)))).ok);
      await prisma.linkRequest.updateMany({ where: { accountId: fresh.id }, data: { createdAt: new Date(Date.now() - 25 * 3_600_000) } });
      check("a day later they can send again", (await sendLink(fresh.id, yt(ID(30)))).ok);
    } finally {
      await prisma.account.delete({ where: { id: fresh.id } });
    }
    check("deleting an account takes its links", (await prisma.linkRequest.count({ where: { accountId: fresh.id } })) === 0);
    check("…and leaves everyone else's", (await myLinks(a.id)).length === 3, await of(a.id));
  } finally {
    await prisma.importJob.deleteMany({ where: { sourceUrl: { contains: "zzLAYLtst" } } });
    await prisma.track.deleteMany({ where: { reciterId: reciter.id } });
    await prisma.reciter.delete({ where: { id: reciter.id } });
    await prisma.account.deleteMany({ where: { name: { startsWith: "test-link-requests" } } });
    const left = await prisma.linkRequest.count({ where: { sourceUrl: { contains: "zzLAYLtst" } } });
    check("nothing of this test is left behind", left === 0, `${left} rows`);
  }
}

async function sentFiles() {
  console.log("\n=== the files ===");
  const [a, b] = await Promise.all(["F1", "F2"].map((n) => createTester(`test-link-requests ${n}`)));
  const reciter = await prisma.reciter.create({ data: { name: "Zz test-link-requests files" } });
  const keys: string[] = [];
  // What the phone's PUT does: the bytes land at the signed key.
  const stage = async (who: string, name = "isha.m4a", bytes = 2048) => {
    const signed = await signFile(who, name, bytes);
    if (!signed.ok) return signed;
    keys.push(signed.key);
    await putObject(signed.key, Buffer.alloc(bytes, 1), signed.contentType);
    return signed;
  };
  const send = async (who: string, name = "isha.m4a", note: string | null = null) => {
    const signed = await stage(who, name);
    if (!signed.ok) throw new Error(signed.error);
    const done = await confirmFile(who, signed.key, name, note);
    if (!done.ok) throw new Error(done.error);
    return signed.key;
  };
  const row = (key: string) => prisma.linkRequest.findUnique({ where: { uploadKey: key } });
  const mineOf = async (who: string, key: string) => {
    const id = (await row(key))?.id;
    return (await myLinks(who)).find((l) => l.id === id);
  };
  const openOf = async (key: string) => (await openRequests()).find((r) => r.sourceUrl === `upload:${key}`);

  try {
    // -- what may be sent
    const exe = await signFile(a.id, "setup.exe", 100);
    check("a file that is not audio or video is refused", !exe.ok && exe.status === 400, JSON.stringify(exe));
    const huge = await signFile(a.id, "night.m4a", TESTER_MAX_FILE_BYTES + 1);
    check("one past the size is refused with the size", !huge.ok && huge.status === 413 && /100 MB/.test(huge.error), JSON.stringify(huge));
    const empty = await signFile(a.id, "night.m4a", 0);
    check("an empty one is refused", !empty.ok && empty.status === 400);
    const signed = await stage(a.id, "Taraweeh night 3.m4a");
    check("a recording is signed for, at a staged key", signed.ok && STAGED_KEY.test(signed.key), JSON.stringify(signed));
    if (!signed.ok) throw new Error("no key to go on with");
    check("on this machine the bytes go to the dev route, never a bucket", signed.url.startsWith("/api/link-requests/file?key="));

    // -- confirming
    const never = await confirmFile(a.id, "staging/00000000-0000-4000-8000-000000000000.m4a", "x.m4a", null);
    check("a file that never arrived is not filed", !never.ok && never.status === 400);
    const elsewhere = await confirmFile(a.id, "audio/someone-elses.mp3", "x.mp3", null);
    check("a key outside staging is refused", !elsewhere.ok && elsewhere.status === 400);
    const done = await confirmFile(a.id, signed.key, "../../Taraweeh night 3.m4a", "  Imam   Yusuf  ");
    check("the file is filed", done.ok);
    const mineRow = await mineOf(a.id, signed.key);
    check("…and reads as its own name, In line", mineRow?.label === "Taraweeh night 3.m4a" && mineRow.file && mineRow.state === "line" && mineRow.line === "Sent today", JSON.stringify(mineRow));
    check("asked again, it is still one row", (await confirmFile(a.id, signed.key, "x.m4a", null)).ok && (await myLinks(a.id)).length === 1);
    const steal = await confirmFile(b.id, signed.key, "x.m4a", null);
    check("someone else can't claim it", !steal.ok && (await myLinks(b.id)).length === 0);
    check("nobody else sees it", (await myLinks(b.id)).length === 0);
    check("the worker's sweep leaves a waiting file alone", await stagedKeyIsReferenced(signed.key));
    check("…and would take one nothing answers for", !(await stagedKeyIsReferenced("staging/00000000-0000-4000-8000-000000000000.m4a")));

    const open = await openOf(signed.key);
    check("the owner sees it with who, its size and the reciter they named", open?.label === "Taraweeh night 3.m4a" && open.names[0] === a.name && open.file?.size === "2 KB" && open.file.note === "Imam Yusuf" && open.progress === null, JSON.stringify(open));
    check("no job exists until the owner's tap", (await prisma.importJob.count({ where: { uploadKey: signed.key } })) === 0);

    // -- the routes
    const anon = await files.POST(req("/api/link-requests/file", "POST", null, { step: "sign", name: "a.m4a", size: 10 }));
    check("nobody signed in can't send a file", anon.status === 401);
    const viaRoute = await files.POST(req("/api/link-requests/file", "POST", await cookie(b.id), { step: "sign", name: "fajr.mp3", size: 512 }));
    const routed = (await viaRoute.json()) as { key: string; url: string; contentType: string };
    keys.push(routed.key);
    check("the route signs", viaRoute.status === 200 && routed.contentType === "audio/mpeg", JSON.stringify(routed));
    const put = await files.PUT(new Request(`http://localhost${routed.url}`, { method: "PUT", headers: { cookie: await cookie(b.id) }, body: Buffer.alloc(512, 2) }));
    check("the dev route takes the bytes", put.status === 200 && (await objectSize(routed.key)) === 512);
    const twice = await files.PUT(new Request(`http://localhost${routed.url}`, { method: "PUT", headers: { cookie: await cookie(b.id) }, body: Buffer.alloc(9, 3) }));
    check("…once: a key already written is not overwritten", twice.status === 400 && (await objectSize(routed.key)) === 512);
    const fin = await files.POST(req("/api/link-requests/file", "POST", await cookie(b.id), { step: "done", key: routed.key, name: "fajr.mp3" }));
    const finished = (await fin.json()) as { links: { label: string }[] };
    check("…and files it, answering with the list", fin.status === 200 && finished.links[0]?.label === "fajr.mp3", JSON.stringify(finished).slice(0, 200));

    // -- the owner's tap
    const noReciter = await addFile(mineRow!.id, {});
    const ghost = await addFile(mineRow!.id, { reciterId: "nobody-by-this-id" });
    check("a tap with no reciter, or one that isn't there, is refused", !noReciter.ok && !ghost.ok);
    check("…and the file is still there to add", (await objectSize(signed.key)) === 2048 && (await row(signed.key))?.approvedAt === null);
    const taps = await Promise.all([addFile(mineRow!.id, { reciterId: reciter.id }), addFile(mineRow!.id, { reciterId: reciter.id })]);
    const jobs = await prisma.importJob.findMany({ where: { uploadKey: signed.key } });
    check("two taps of Add queue one upload, under the owner's reciter", taps.every((t) => t.ok) && jobs.length === 1 && jobs[0].status === "queued" && jobs[0].reciterId === reciter.id, JSON.stringify(jobs.map((j) => j.status)));
    check("…with no surah on it, so it lands in drafts for review", (jobs[0].options as { surahNumber?: number | null }).surahNumber == null);
    check("the request reads Queued and offers no second Add", (await openOf(signed.key))?.progress === "queued");
    await prisma.importJob.update({ where: { id: jobs[0].id }, data: { status: "claimed", claimedAt: new Date() } });
    check("a file a worker is on can't be declined from under it", (await declineLink(`upload:${signed.key}`, null)) === null && (await row(signed.key))?.status === "sent");

    // -- the job ends in a recitation
    const made = await prisma.track.create({
      data: { reciterId: reciter.id, title: "Zz file one", audioUrl: `/api/files/zz-file-${Date.now()}.mp3`, durationSeconds: 60 },
    });
    await prisma.importJob.update({ where: { id: jobs[0].id }, data: { status: "done", trackId: made.id, claimedAt: null } });
    await settleFiles();
    check("the finished job hands its recitation to the request", (await row(signed.key))?.trackId === made.id);
    check("a draft is Waiting for a look to the sender", (await mineOf(a.id, signed.key))?.state === "waiting" && (await openOf(signed.key))?.progress === "draft");
    await prisma.importJob.delete({ where: { id: jobs[0].id } });
    await settleFiles(new Date(Date.now() + 3_600_000));
    check("the job's row may go once its recitation is known", (await row(signed.key))?.status === "sent");
    await prisma.track.update({ where: { id: made.id }, data: { publishedAt: new Date() } });
    await tellAdded();
    const added = await mineOf(a.id, signed.key);
    check("published, it reads Added and plays", added?.state === "added" && added.track?.id === made.id, JSON.stringify(added?.state));
    check("…the sender is marked told", (await row(signed.key))?.notifiedAt !== null);
    check("…and it has left the owner's Requests", (await openOf(signed.key)) === undefined);
    check("a file's notification says recitation", addedText(["x"], true).title === "Your recitation is in Layl" && addedText(["x", "y"], true).title === "2 of your recitations are in Layl");
    await prisma.track.delete({ where: { id: made.id } });
    await settleFiles();
    check("the recitation deleted later: Not added", (await mineOf(a.id, signed.key))?.state === "declined");

    // -- the day's two
    check(`${FILES_PER_DAY} files in a day go through`, FILES_PER_DAY === 2 && Boolean(await send(a.id, "second.m4a")));
    const third = await signFile(a.id, "third.m4a", 100);
    check("the next is refused before a byte is sent", !third.ok && third.status === 429 && /2 files a day/.test(third.error), JSON.stringify(third));
    check("…and links are counted apart", (await sendLink(a.id, yt(ID(40)))).ok);

    // -- declined: the file leaves storage
    const bKey = routed.key;
    check("declining a waiting file deletes it", (await declineLink(`upload:${bKey}`, "not_quran")) === 1 && (await objectSize(bKey)) === null);
    const declined = await mineOf(b.id, bKey);
    check("…and the sender reads why", declined?.state === "declined" && declined.line === "Not added · Not Qur'an recitation", JSON.stringify(declined));
    check("…and nothing answers for the key any more", !(await stagedKeyIsReferenced(bKey)));

    // -- a job removed, a failure, a week's wait
    const queued = await send(b.id, "queued.m4a");
    await addFile((await row(queued))!.id, { reciterId: reciter.id });
    await settleFiles();
    check("just queued, with its job: untouched", (await row(queued))?.status === "sent");
    await prisma.importJob.updateMany({ where: { uploadKey: queued }, data: { status: "failed", error: "This isn't Qur'an recitation." } });
    await settleFiles(new Date(Date.now() + 3_600_000));
    const failed = await openOf(queued);
    check("a failed upload stays with the owner, its reason shown", failed?.progress === "failed" && failed.error === "This isn't Qur'an recitation.");
    await prisma.importJob.deleteMany({ where: { uploadKey: queued } });
    await settleFiles(new Date(Date.now() + 3_600_000));
    check("its job removed with nothing made: Not added, the file gone", (await row(queued))?.status === "declined" && (await objectSize(queued)) === null);

    const c = await createTester("test-link-requests F3");
    const old = await send(c.id, "old.m4a");
    await settleFiles(new Date(Date.now() + (FILE_WAIT_DAYS - 1) * 86_400_000));
    check(`a file waits ${FILE_WAIT_DAYS} days`, (await row(old))?.status === "sent" && (await objectSize(old)) !== null);
    await settleFiles(new Date(Date.now() + (FILE_WAIT_DAYS + 1) * 86_400_000));
    check("…and no longer: deleted, Not added", (await row(old))?.status === "declined" && (await objectSize(old)) === null);

    // -- an account going takes its waiting files out of storage
    const kept = await send(c.id, "mine.m4a");
    const gone = await removeMe.POST(req("/api/account/delete", "POST", await cookie(c.id)));
    check("Delete my data deletes the file as well as the row", gone.status === 200 && (await objectSize(kept)) === null && (await row(kept)) === null);
    const d = await createTester("test-link-requests F4");
    const theirs = await send(d.id, "theirs.m4a");
    await dropFilesOf(d.id);
    check("…and so does the owner removing a tester", (await objectSize(theirs)) === null);
  } finally {
    await prisma.importJob.deleteMany({ where: { uploadKey: { in: keys } } });
    await prisma.track.deleteMany({ where: { reciterId: reciter.id } });
    await prisma.reciter.delete({ where: { id: reciter.id } });
    await prisma.account.deleteMany({ where: { name: { startsWith: "test-link-requests" } } });
    const { deleteObject } = await import("@/lib/storage");
    let left = 0;
    for (const key of keys) {
      if ((await objectSize(key)) !== null) {
        left++;
        await deleteObject(key).catch(() => {});
      }
    }
    // The first file was added (its worker would have deleted it) and the
    // second still waited when its account went with the test's cleanup.
    check("no file of this test is left in storage that the code should have removed", left <= 2, `${left} left`);
    check("no row of this test is left behind", (await prisma.linkRequest.count({ where: { uploadKey: { in: keys } } })) === 0);
  }
}

/**
 * Since Dec 10 2026 the sender names the reciter, and what they send is
 * queued at once and may go up on its own (lib/tester-post.ts). TikTok
 * addresses here: a YouTube one asks YouTube for a preview as it queues.
 */
async function testerSends() {
  console.log("\n=== the sender names the reciter ===");
  // Queueing kicks the worker; never a real dispatch from a test.
  delete process.env.GITHUB_DISPATCH_TOKEN;
  const tt = (n: number) => `https://www.tiktok.com/@zzlayltst/video/77000000000000000${String(n).padStart(2, "0")}`;
  const [e, f] = await Promise.all(["E", "F"].map((n) => createTester(`test-link-requests ${n}`)));
  const listed = await prisma.reciter.create({ data: { name: "Zz Tester Reciter" } });
  const hidden = await prisma.reciter.create({ data: { name: "Zz Hidden Reciter" } });
  const keys: string[] = [];
  const own = await prisma.track.create({
    data: { reciterId: listed.id, title: "Zz listed", audioUrl: `/api/files/zz-listed-${Date.now()}.mp3`, durationSeconds: 60, publishedAt: new Date() },
  });
  const jobFor = (url: string) => prisma.importJob.findUnique({ where: { sourceUrl: url } });
  const stateOf = async (who: string, url: string) => (await myLinks(who)).find((l) => l.label === linkLabel(url));

  try {
    // -- the name rules, pure
    check("a name in small letters is given its capitals", cleanReciterName("abdul basit").ok && (cleanReciterName("abdul basit") as { name: string }).name === "Abdul Basit");
    check("digits, links and one letter are not a name", !cleanReciterName("Qari 2").ok && !cleanReciterName("http://x").ok && !cleanReciterName("a").ok);
    check("Arabic is a name", cleanReciterName("عبد الباسط").ok);
    const R = [{ id: "1", name: "Abdulbasit Abdulsamad" }, { id: "2", name: "Hassan Saleh" }, { id: "3", name: "Majid Rahman" }];
    check("another spelling of someone here is them", sameReciter("Abdel Basset Abdel Samad", R)?.id === "1" && sameReciter("hasan saleh", R)?.id === "2");
    check("…and a title in front doesn't make a new one", sameReciter("Sheikh Majid Rahman", R)?.id === "3");
    check("'abdul basit' is offered Abdulbasit Abdulsamad", likelyReciters("abdul basit", R)[0]?.id === "1");
    check("a new name is nobody", sameReciter("Yusuf Ali", R) === null);

    // -- reading the choice on the server
    check("an existing reciter the library shows is taken", (await readTesterReciter({ reciterId: listed.id })).ok);
    const ghost = await readTesterReciter({ reciterId: hidden.id });
    check("…one with nothing in the library is not", !ghost.ok);
    const spelled = await readTesterReciter({ reciterName: "zz tester-reciter" });
    check("a typed name spelling one here is that one, not a second", spelled.ok && spelled.reciter.reciterId === listed.id, JSON.stringify(spelled));
    const fresh = await readTesterReciter({ reciterName: "  zz brand   new " });
    check("a new name is kept as a name, tidied", fresh.ok && fresh.reciter.reciterName === "Zz Brand New", JSON.stringify(fresh));

    // -- a link sent with its reciter is queued as it is sent
    const sent = await sendLink(e.id, tt(1), { reciterId: listed.id });
    const job = await jobFor(tt(1));
    const r1 = await prisma.linkRequest.findFirst({ where: { accountId: e.id, sourceUrl: tt(1) } });
    check("sent with a reciter: queued at once, under it", sent.ok && job?.status === "queued" && job.reciterId === listed.id && r1?.approvedAt !== null, JSON.stringify(job?.status));
    const l1 = await stateOf(e.id, tt(1));
    check("…and reads In line, with the reciter", l1?.state === "line" && l1.reciter === "Zz Tester Reciter", JSON.stringify(l1));
    const badName = await sendLink(e.id, tt(2), { reciterName: "Qari 123" });
    check("a name that isn't one is refused and nothing is kept", !badName.ok && badName.status === 400 && (await myLinks(e.id)).length === 1);
    const viaRoute = await mine.POST(req("/api/link-requests", "POST", await cookie(f.id), { text: tt(1), reciterName: "Zz Somebody Else" }));
    check("someone else sending the same link joins it: one job, their own row", viaRoute.status === 200 && (await prisma.importJob.count({ where: { sourceUrl: tt(1) } })) === 1 && (await myLinks(f.id)).length === 1);
    const legacy = await sendLink(e.id, tt(3));
    check("a phone on the old build (no reciter) waits for the owner's tap, no job", legacy.ok && (await jobFor(tt(3))) === null && (await stateOf(e.id, tt(3)))?.state === "line");
    check("the owner sees the sender's reciter on the request", (await openRequests()).find((o) => o.sourceUrl === tt(1))?.reciter === "Zz Tester Reciter");

    // -- where it stands as the worker goes
    await prisma.importJob.update({ where: { id: job!.id }, data: { status: "claimed", claimedAt: new Date() } });
    check("a worker on it: Checking", (await stateOf(e.id, tt(1)))?.state === "checking");
    await prisma.importJob.update({ where: { id: job!.id }, data: { status: "failed", error: "This isn't Qur'an recitation." } });
    check("its import failed: Waiting for a look (the owner decides)", (await stateOf(e.id, tt(1)))?.state === "waiting");
    const draft = await prisma.track.create({
      data: {
        reciterId: listed.id, title: "Zz Al-Mulk", audioUrl: `/api/files/zz-mulk-${Date.now()}.mp3`, durationSeconds: 60, sourceUrl: tt(1),
        surahNumber: 67, ayahStart: 1, ayahEnd: 5, detectionMethod: "audio", detectionConfidence: 0.9, needsReview: true,
      },
    });
    await prisma.importJob.update({ where: { id: job!.id }, data: { status: "done", trackId: draft.id, error: null } });
    check("done, as a draft: Waiting for a look", (await stateOf(e.id, tt(1)))?.state === "waiting");

    // -- posting only when every check passes
    const clean = { needsReview: false, surahNumber: 67, ayahStart: 1, ayahEnd: 5, detectionMethod: "audio", detectionConfidence: 0.9, publishedAt: null };
    const ok = { listed: true, madeByThisImport: false };
    check("clean, heard, sure, one piece, a listed reciter: posts", mayPostUnattended(clean, 1, ok).post);
    check("flagged for review: kept", !mayPostUnattended({ ...clean, needsReview: true }, 1, ok).post);
    check("a surah read off the title: kept (a title is a guess)", !mayPostUnattended({ ...clean, detectionMethod: "title" }, 1, ok).post);
    check("below the bar: kept", !mayPostUnattended({ ...clean, detectionConfidence: 0.64 }, 1, ok).post);
    check("no range: kept", !mayPostUnattended({ ...clean, ayahEnd: null }, 1, ok).post);
    check("a split, several surahs: kept", !mayPostUnattended(clean, 2, ok).post);
    check("a reciter off the library, not made by it: kept", !mayPostUnattended(clean, 1, { listed: false, madeByThisImport: false }).post);
    check("…a new reciter this import made: posts", mayPostUnattended(clean, 1, { listed: false, madeByThisImport: true }).post);

    const held = await postIfClean(job!, [draft]);
    check("on the database: flagged, it stays a draft", held?.post === false && (await prisma.track.findUnique({ where: { id: draft.id } }))?.publishedAt === null, JSON.stringify(held));
    await prisma.track.update({ where: { id: draft.id }, data: { needsReview: false } });
    const posted = await postIfClean(job!, [draft]);
    check("clean: it goes up", posted?.post === true && (await prisma.track.findUnique({ where: { id: draft.id } }))?.publishedAt !== null, JSON.stringify(posted));
    const added = await stateOf(e.id, tt(1));
    check("…and the sender reads Added, recent, with it to play", added?.state === "added" && added.recent && added.track?.id === draft.id, JSON.stringify(added?.state));
    check("…and both senders are told", (await tellAdded()) >= 0 && (await prisma.linkRequest.count({ where: { sourceUrl: tt(1), notifiedAt: { not: null } } })) === 2);
    check("asked again, nothing more happens", (await postIfClean(job!, [draft]))?.post === false);

    // -- the worker asks the site to tell; a stranger can't wake the database
    const post = (headers: Record<string, string>) => published.POST(new Request("http://localhost/api/worker/published", { method: "POST", headers }));
    check("a stranger asking the site to tell is turned away", (await post({})).status === 401);
    check("…a wrong key too", (await post({ [WORKER_KEY_HEADER]: "0".repeat(64) })).status === 401);
    // The key is a hash of the database password; the local database has
    // none (no key, so the route refuses everyone), production's has one.
    const realUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL = "postgresql://u:zz-test-password@db.example.test/x";
    try {
      check("no password, no key: a dev server takes nobody", (() => { process.env.DATABASE_URL = realUrl; const k = workerKey(); process.env.DATABASE_URL = "postgresql://u:zz-test-password@db.example.test/x"; return k === null || new URL(realUrl!).password !== ""; })());
      check("the worker's key is taken", workerKey() !== null && (await post({ [WORKER_KEY_HEADER]: workerKey()! })).status === 204);
      check("…and again at once, still taken (told at the end of the wait)", (await post({ [WORKER_KEY_HEADER]: workerKey()! })).status === 204);
    } finally {
      process.env.DATABASE_URL = realUrl;
    }

    const ownersJob = await prisma.importJob.create({ data: { sourceUrl: tt(4), reciterId: listed.id, status: "done" } });
    check("the owner's own import is not a tester's: left to the owner", (await postIfClean(ownersJob, [draft])) === null);

    // -- the owner's no takes a queued link out of the queue
    await sendLink(e.id, tt(5), { reciterId: listed.id });
    check("queued", (await jobFor(tt(5)))?.status === "queued");
    await declineLink(tt(5), "not_quran");
    check("declined: its job is gone, the sender reads why", (await jobFor(tt(5))) === null && (await stateOf(e.id, tt(5)))?.state === "declined");

    // -- a file sent with its reciter
    const refusedSign = await files.POST(req("/api/link-requests/file", "POST", await cookie(f.id), { step: "sign", name: "a.m4a", size: 100, reciterName: "1" }));
    check("a file's reciter is asked before a byte goes up", refusedSign.status === 400);
    const signed = await signFile(f.id, "maghrib.m4a", 1024);
    if (!signed.ok) throw new Error(signed.error);
    keys.push(signed.key);
    await putObject(signed.key, Buffer.alloc(1024, 1), signed.contentType);
    const done = await confirmFile(f.id, signed.key, "maghrib.m4a", null, { reciterName: "Zz File Reciter" });
    const fileJob = await prisma.importJob.findFirst({ where: { uploadKey: signed.key } });
    check("sent with a reciter: queued at once, no tap", done.ok && fileJob?.status === "queued" && fileJob.reciterName === "Zz File Reciter", JSON.stringify(fileJob?.status));
    check("the worker's sweep leaves it alone", await stagedKeyIsReferenced(signed.key));
    await dropFilesOf(f.id);
    check("Delete my data before it begins: the job and the file both go", (await prisma.importJob.count({ where: { uploadKey: signed.key } })) === 0 && (await objectSize(signed.key)) === null);
  } finally {
    await prisma.importJob.deleteMany({ where: { OR: [{ sourceUrl: { contains: "zzlayltst" } }, { uploadKey: { in: keys } }] } });
    await prisma.track.deleteMany({ where: { reciterId: { in: [listed.id, hidden.id] } } });
    await prisma.account.deleteMany({ where: { name: { startsWith: "test-link-requests" } } });
    await prisma.reciter.deleteMany({ where: { id: { in: [listed.id, hidden.id] } } });
    await prisma.reciter.deleteMany({ where: { name: { in: ["Zz File Reciter", "Zz Brand New", "Zz Somebody Else"] } } });
    const { deleteObject } = await import("@/lib/storage");
    for (const key of keys) if ((await objectSize(key)) !== null) await deleteObject(key).catch(() => {});
    check("nothing of the sender's part is left behind", (await prisma.linkRequest.count({ where: { sourceUrl: { contains: "zzlayltst" } } })) === 0);
    void own;
  }
}

async function main() {
  paste();
  await rows();
  await sentFiles();
  await testerSends();
  console.log(failures === 0 ? "\nAll passed." : `\n${failures} FAILED.`);
  await prisma.$disconnect();
  process.exit(failures === 0 ? 0 : 1);
}
void main();
