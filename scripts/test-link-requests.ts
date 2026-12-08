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
 * Makes three throwaway testers, one throwaway reciter and its tracks (fake
 * YouTube ids no video has), and deletes them whether it passes or not.
 */
import "dotenv/config";

import { prisma } from "@/lib/prisma";
import { createSessionToken, SESSION_COOKIE } from "@/lib/auth";
import { createTester } from "@/lib/testers";
import { validateSourceUrl } from "@/lib/extract";
import { declineLabel, linkLabel, LINKS_PER_DAY, MAX_PASTE_LENGTH, readLink } from "@/lib/link-read";
import { addedText, declineLink, myLinks, openRequests, sendLink, tellAdded } from "@/lib/link-requests";
import * as mine from "../app/api/link-requests/route";
import * as owners from "../app/api/admin/link-requests/route";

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
  refused("Instagram's share address", "https://www.instagram.com/share/reel/BAbCdEfGh", "Open the reel and copy its own link");

  is("TikTok", "https://www.tiktok.com/@reciter.x/video/7301234567890123456?_t=8abc&_r=1", "https://www.tiktok.com/@reciter.x/video/7301234567890123456");
  is("TikTok's short link", "https://vm.tiktok.com/ZMabc12Xy/", "https://vm.tiktok.com/ZMabc12Xy/");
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
    check("…and it reads Sent today", l1?.state === "sent" && l1.line === "Sent today" && l1.track === null, JSON.stringify(l1));
    const again = await sendLink(a.id, yt(ID(1)) + "&t=10s");
    check("the same video in another spelling is the same link", again.ok && again.note === "Already in your links" && (await myLinks(a.id)).length === 1, await of(a.id));
    const twoAtOnce = await Promise.all([sendLink(c.id, yt(ID(9))), sendLink(c.id, yt(ID(9)))]);
    check("two taps of Send make one row", twoAtOnce.every((r) => r.ok) && (await myLinks(c.id)).length === 1);
    const bad = await sendLink(a.id, "https://www.facebook.com/watch/?v=1");
    check("a link from elsewhere is refused and nothing is kept", !bad.ok && bad.status === 400 && (await myLinks(a.id)).length === 1);

    const bSame = await sendLink(b.id, yt(ID(1)));
    check("B sends the same video and has their own row", bSame.ok && bSame.note === null && (await myLinks(b.id)).length === 1);
    check("A doesn't see B's, nor B A's", (await myLinks(a.id)).length === 1 && (await myLinks(c.id)).every((l) => !l.label.endsWith(ID(1))));
    const open1 = (await openRequests()).find((r) => r.sourceUrl === yt(ID(1)));
    check("the owner sees one request, from both", open1?.names.join("+") === `${a.name}+${b.name}` && open1.progress === null, JSON.stringify(open1));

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
    check("…nor decline anyone's link", strike.status === 403 && (await one(b.id, 1))?.state === "sent");

    // -- a draft says nothing; a publish says Added
    const t1 = await track(1);
    check("a draft with that link still reads Sent", (await one(a.id, 1))?.state === "sent");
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
    check("unpublished again: it stops saying Added by itself", (await one(a.id, 1))?.state === "sent");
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

async function main() {
  paste();
  await rows();
  console.log(failures === 0 ? "\nAll passed." : `\n${failures} FAILED.`);
  await prisma.$disconnect();
  process.exit(failures === 0 ? 0 : 1);
}
void main();
