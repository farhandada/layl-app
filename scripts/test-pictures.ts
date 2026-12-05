/**
 * No screen asks the bucket's own host for a picture (lib/picture-src.ts).
 *
 * A tester's phone (Dec 4 2026) drew no reciter photos and no covers but the
 * old /api/files ones: the page could not load pub-….r2.dev, while the service
 * worker, which fetches the audio from the same host, could. So every stored
 * picture is asked for at this site's /api/files address and the worker
 * fetches it from the bucket (public/sw.js storedPicture, `pnpm test:sw`).
 *
 * Two halves: pictureSrc itself, then every screen walked in iPhone-sized
 * WebKit for both sign-ins, failing on any <img> pointed at an r2.dev host. A
 * picture drawn with a raw `src={photoUrl}` instead of through ReciterAvatar,
 * CoverArt or pictureSrc fails the walk wherever the local library holds a
 * bucket URL (Hassan Saleh's photo; covers imported since Nov 29).
 *
 * Needs the dev server: `pnpm dev`, then `pnpm test:pictures`.
 */
import { devices } from "playwright";
import { pictureSrc } from "@/lib/picture-src";
import { launchWebKit } from "./webkit-ready";

const BASE = process.env.PHONE_BASE ?? "http://localhost:3000";
let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `\n        ${detail}`}`);
}

const BUCKET = "https://pub-6c87940e13404e2c8fd0ed034c6eb2f2.r2.dev";
check("a bucket photo is asked for here", pictureSrc(`${BUCKET}/reciters/a.jpg`) === "/api/files/reciters/a.jpg");
check("a bucket cover is asked for here", pictureSrc(`${BUCKET}/covers/b.webp`) === "/api/files/covers/b.webp");
check("an /api/files address is left alone", pictureSrc("/api/files/covers/c.jpg") === "/api/files/covers/c.jpg");
check("a surah tile is left alone", pictureSrc("/surah-art/small/18.jpg") === "/surah-art/small/18.jpg");
check("another site's picture is left alone", pictureSrc("https://i.ytimg.com/vi/x/hq.jpg") === "https://i.ytimg.com/vi/x/hq.jpg");
check("a host merely containing r2.dev is left alone", pictureSrc("https://r2.dev.evil.test/a.jpg") === "https://r2.dev.evil.test/a.jpg");
check("no picture stays none", pictureSrc(null) === null && pictureSrc("") === null);

async function main() {
  const browser = await launchWebKit();
  for (const who of ["tester", "owner"] as const) {
    const context = await browser.newContext({ ...devices["iPhone 15"] });
    await context.addInitScript("window.__name = (f) => f");
    const page = await context.newPage();
    await page.goto(`${BASE}/api/dev/as?role=${who}`);
    await page.waitForTimeout(1200);
    const reciters: string[] = await page.evaluate(() =>
      fetch("/api/reciters")
        .then((r) => r.json())
        .then((d) => (Array.isArray(d) ? d : (d.reciters ?? [])).map((x: { id: string }) => x.id))
        .catch(() => []),
    );
    const routes = [
      "/?welcomed=1",
      "/search",
      "/library",
      "/reciters",
      ...reciters.map((id) => `/reciter/${id}`),
      "/surah/1",
      "/surah/18",
      "/account",
      "/account/history",
      "/discover",
    ];
    // Every address a picture was asked for, as the page asked it.
    const asked = new Set<string>();
    page.on("request", (r) => {
      if (r.resourceType() === "image") asked.add(r.url());
    });
    let pictures = 0;
    const bad: string[] = [];
    for (const route of routes) {
      await page.goto(BASE + route);
      await page.waitForTimeout(800);
      const srcs = await page.evaluate(() => [...document.images].map((i) => i.getAttribute("src") ?? ""));
      pictures += srcs.length;
      for (const src of srcs) if (/\.r2\.dev\//i.test(src)) bad.push(`${route}: ${src.slice(0, 90)}`);
    }
    for (const url of asked) if (/\.r2\.dev\//i.test(url) && !bad.some((b) => b.includes(url.slice(0, 90)))) bad.push(`asked: ${url.slice(0, 90)}`);
    check(`${who}: ${routes.length} screens, ${pictures} pictures, none asked of the bucket's host`, bad.length === 0, bad.slice(0, 8).join("\n        "));
    await context.close();
  }
  await browser.close();
  console.log(failures ? `\n${failures} check(s) failed.` : "\nAll checks passed.");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
