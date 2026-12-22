/**
 * Searching for an ayah, on a phone (WebKit at iPhone size, the dev server):
 * who is listed, and where a tap really starts.
 *
 *   pnpm test:verse-search [folder for pictures]
 *
 * Four throwaway recitations of Al-Kawthar, deleted after, on a stored file
 * of the library's that is only read. One has 20s cut out in front of the
 * ayah, so its start in the original (60s) and as played (40s) differ: 60
 * is what a missing conversion sounds like. One has the ayah's start itself
 * cut away, one is timed by whisper, one is a draft: none may be listed.
 */
import "dotenv/config";
import { devices } from "playwright";
import { SESSION_COOKIE, createSessionToken } from "../lib/auth";
import { prisma } from "../lib/prisma";
import { launchWebKit } from "./webkit-ready";

const BASE = process.env.PHONE_BASE_URL ?? "http://localhost:3000";
const OUT = process.argv[2];
let failed = 0;
function check(label: string, ok: boolean, detail: string) {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(56)} ${detail}`);
}

async function main() {
  const file = await prisma.track.findFirstOrThrow({
    where: { audioUrl: { startsWith: "/api/files/" }, durationSeconds: { gt: 200 }, publishedAt: { not: null } },
    select: { audioUrl: true, durationSeconds: true },
  });
  const tester = await prisma.account.findFirstOrThrow({ where: { name: "Dev tester" } });
  const reciter = await prisma.reciter.create({ data: { name: "Test Verse Reciter" } });
  const t = (ayah: number, startSeconds: number, endSeconds: number) => ({ ayah, startSeconds, endSeconds, confidence: 1 });
  const timings = [t(0, 5, 9), t(1, 33, 50), t(2, 60, 75), t(3, 80, 95)];
  const seg = (start: number, end: number, keep: boolean) => ({ start, end, keep });
  const D = file.durationSeconds;
  const make = (title: string, method: string, segments: ReturnType<typeof seg>[] | null, published = true) =>
    prisma.track.create({
      data: {
        title, reciterId: reciter.id, surahNumber: 108, surahName: "Al-Kawthar", audioUrl: file.audioUrl,
        durationSeconds: D, sourceUrl: `https://example.test/verse/${encodeURIComponent(title)}`,
        publishedAt: published ? new Date() : null,
        ...(segments ? { editMap: { version: 2, sourceDurationSeconds: D + 20, segments } } : {}),
        ayahTimings: { version: 6, method, surahNumber: 108, firstAyah: 1, lastAyah: 3, coverage: 1, timings },
      },
    });
  const browser = await launchWebKit();
  try {
    const cut = await make("Cut before", "forced", [seg(0, 10, true), seg(10, 30, false), seg(30, D + 20, true)]);
    await make("Start cut away", "forced", [seg(0, 55, true), seg(55, 65, false), seg(65, D + 20, true)]);
    await make("Whisper", "whisper", null);
    await make("Draft", "forced", null, false);

    const context = await browser.newContext({ ...devices["iPhone 15 Pro"], serviceWorkers: "block" });
    await context.addCookies([{ name: SESSION_COOKIE, value: await createSessionToken("listener", tester.id), url: BASE }]);
    // Told already, so nothing one-off stands over the list.
    await context.addInitScript(() => localStorage.setItem("layl:policy-told", "errors juz"));
    const page = await context.newPage();
    const box = page.locator('input[type="search"]');
    const row = page.getByRole("button", { name: "Play Test Verse Reciter from ayah 2", exact: true });
    const at = () => page.evaluate(() => {
      const a = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!;
      a.muted = true;
      return { t: a.currentTime, playing: !a.paused };
    });
    const landed = async (want: number) => {
      await page.waitForFunction((w) => {
        const a = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])");
        return a && !a.paused && a.currentTime > w + 0.2 && a.currentTime < w + 5;
      }, want, { timeout: 15_000 }).catch(() => {});
      return at();
    };
    const near = (s: { t: number; playing: boolean }, want: number) => s.playing && s.t >= want && s.t < want + 5;

    await page.goto(`${BASE}/search`);
    await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
    // Typed before the page is alive, the letters reach nobody: the dev
    // server compiles the screen on its first open.
    await page.waitForLoadState("networkidle").catch(() => {});
    await box.fill("108:2");
    await row.first().waitFor({ timeout: 10_000 }).catch(async (e) => {
      if (OUT) await page.screenshot({ path: `${OUT}/stuck.png` });
      throw e;
    });
    // The Friends sheet, once per account (components/profile-notice.tsx).
    const done = page.locator('[role="dialog"]').getByRole("button", { name: "Done" });
    if (await done.waitFor({ timeout: 2500 }).then(() => true, () => false)) await done.tap();
    check("one of the four is listed", (await row.count()) === 1, `${await row.count()} listed`);
    check("the heading names the ayah", await page.getByRole("heading", { name: "Al-Kawthar 108:2" }).isVisible(), "Al-Kawthar 108:2");

    await row.tap();
    let s = await landed(39.8);
    check("a tap starts the ayah as played, not as recorded (60)", near(s, 39.8), `at ${s.t.toFixed(1)}s, playing ${s.playing}`);

    // Playing elsewhere in the same recitation: the tap goes to the ayah.
    await page.evaluate(() => { document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!.currentTime = 120; });
    await page.waitForTimeout(400);
    await row.tap();
    s = await landed(39.8);
    check("tapped again from later on, it goes back to the ayah", near(s, 39.8), `at ${s.t.toFixed(1)}s, playing ${s.playing}`);

    await box.fill("kawthar 1");
    const first = page.getByRole("button", { name: "Play Test Verse Reciter from ayah 1", exact: true });
    await first.first().waitFor({ timeout: 15_000 });
    check("ayah 1 has its start in two of them", (await first.count()) === 2, `${await first.count()} listed`);
    // As it is typed on a phone (Dec 22 2026): it asked for a reciter named "ul".
    const kursi = await prisma.track.create({ data: {
      title: "Kursi", reciterId: reciter.id, surahNumber: 2, surahName: "Al-Baqarah", audioUrl: file.audioUrl, durationSeconds: D,
      sourceUrl: "https://example.test/verse/kursi", publishedAt: new Date(),
      ayahTimings: { version: 6, method: "forced", surahNumber: 2, firstAyah: 254, lastAyah: 256, coverage: 1, timings: [t(254, 5, 30), t(255, 40, 80), t(256, 90, 110)] },
    } });
    for (const q of ["2:255", "ayat ul kursi"]) {
      const r = await page.evaluate(async (x) => (await fetch(`/api/search?q=${encodeURIComponent(x)}`)).json(), q);
      check(`"${q}" finds who recites it`, r.verse?.starts?.[kursi.id] !== undefined, JSON.stringify(r.verse?.starts?.[kursi.id] ?? null));
    }
    const api = await page.evaluate(async () => (await fetch("/api/search?q=108:1")).json());
    check("and opens on the Basmala", Math.abs(api.verse.starts[cut.id] - 4.88) < 0.02, `${api.verse.starts[cut.id]}s`);

    for (const q of ["108:4", "last 2 ayat of kawthar"]) {
      await box.fill(q);
      await page.getByText(/^No results for/).waitFor({ timeout: 10_000 }).catch(() => {});
      check(`"${q}" lists nothing`, (await page.getByRole("button", { name: /from ayah/ }).count()) === 0, "none");
    }
    if (OUT) {
      await box.fill("33:35");
      await page.getByRole("button", { name: /from ayah 35/ }).first().waitFor({ timeout: 10_000 });
      await page.waitForTimeout(800);
      await page.screenshot({ path: `${OUT}/verse.png` });
      await box.fill("");
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${OUT}/box.png` });
    }
  } finally {
    await prisma.track.deleteMany({ where: { reciterId: reciter.id } });
    await prisma.reciter.delete({ where: { id: reciter.id } });
    await prisma.$disconnect();
    await browser.close();
  }
  console.log(failed ? `\n${failed} failed` : "\nall passed");
  process.exit(failed ? 1 : 0);
}

void main();
