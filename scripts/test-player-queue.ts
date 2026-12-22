/**
 * The player's queue where it hands over from one recitation to the next, in
 * WebKit at iPhone size (the dev server, or PHONE_BASE_URL):
 *
 *   pnpm test:player-queue
 *
 * Each check is a bug found Dec 22 2026 and fails with its fix taken out:
 * the next recitation reached by itself was never counted (nor could it tick
 * a juz), Play stayed dead after the signal came back, Previous started the
 * earlier surah at the later one's saved place, and Shuffle with Repeat all
 * stopped where the new lap began with the one that had just ended.
 *
 * Two different stored files, only read: with one file for both, the player
 * takes another path, which is how the first of these was missed. The
 * people, reciter and recitations are throwaway and deleted after.
 */
import "dotenv/config";
import { devices, type Page } from "playwright";
import { SESSION_COOKIE, createSessionToken } from "../lib/auth";
import { prisma } from "../lib/prisma";
import { launchWebKit } from "./webkit-ready";

const BASE = process.env.PHONE_BASE_URL ?? "http://localhost:3000";
const AUDIO = "audio:not([data-clip-audio])";
const NAME = "Test Queue Reciter";
const SOURCE = "https://example.test/player-queue/";
let failed = 0;
function check(label: string, ok: boolean, detail: unknown = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(66)} ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
}

async function main() {
  const browser = await launchWebKit();
  const clean = async () => {
    await prisma.track.deleteMany({ where: { sourceUrl: { startsWith: SOURCE } } });
    await prisma.reciter.deleteMany({ where: { name: NAME } });
    await prisma.account.deleteMany({ where: { name: "Queuetest A" } });
  };
  await clean();
  try {
    const files = await prisma.track.findMany({
      where: { audioUrl: { startsWith: "/api/files/" }, durationSeconds: { gt: 150 }, publishedAt: { not: null } },
      distinct: ["audioUrl"], take: 2, select: { audioUrl: true, durationSeconds: true },
    });
    if (files.length < 2) throw new Error("needs two stored files over 150s in the local library");
    const me = await prisma.account.create({ data: { name: "Queuetest A", role: "listener", profileNoticeAt: new Date() } });
    const reciter = await prisma.reciter.create({ data: { name: NAME } });
    const [a, b] = await Promise.all(files.map((f, i) => prisma.track.create({ data: {
      title: `Queue ${i}`, reciterId: reciter.id, surahNumber: 15 + i, surahName: `Queue ${i}`, audioUrl: f.audioUrl,
      durationSeconds: f.durationSeconds, sourceUrl: `${SOURCE}${i}`, publishedAt: new Date(),
    } })));
    const token = await createSessionToken("listener", me.id);

    const open = async (saved: object, only?: string[]) => {
      const ids = only ?? [a.id, b.id];
      const context = await browser.newContext({ ...devices["iPhone 15 Pro"], serviceWorkers: "block" });
      await context.addCookies([{ name: SESSION_COOKIE, value: token, url: BASE }]);
      const fresh = (await (await context.request.get(`${BASE}/api/tracks/refresh?ids=${ids.join(",")}`)).json()).tracks as { id: string }[];
      const page = await context.newPage();
      const starts: string[] = [];
      page.on("request", (r) => {
        if (!r.url().includes("/api/plays") || r.method() !== "POST") return;
        const body = r.postData() ?? "";
        if (body.includes('"start"')) starts.push(body.includes(a.id) ? "a" : body.includes(b.id) ? "b" : "?");
      });
      // The audio's network: held, refused or let through.
      const net = { mode: "on" as "on" | "off" | "held" };
      await page.route(/\.mp3|level-audio/, async (route) => {
        while (net.mode === "held") await new Promise((r) => setTimeout(r, 50));
        await (net.mode === "off" ? route.abort() : route.continue()).catch(() => {});
      });
      // The lock screen's own handlers, to press them without a tap.
      // On the prototype: WebKit may drop a patch on the instance.
      await page.addInitScript("window.lock={};{const P=MediaSession.prototype,o=P.setActionHandler;P.setActionHandler=function(k,f){if(f)window.lock[k]=f;return o.call(this,k,f)}}");
      await page.addInitScript(([key, value]) => {
        if (sessionStorage.getItem("seeded")) return;
        sessionStorage.setItem("seeded", "1");
        localStorage.setItem(key, value);
      }, ["recitations:player", JSON.stringify({
        queue: ids.map((id) => fresh.find((t) => t.id === id)), index: 0, position: 0, repeat: "off", shuffle: false, account: me.id, ...saved,
      })]);
      return { context, page, starts, net };
    };
    const go = async (page: Page) => { await page.goto(`${BASE}/library`); await page.getByRole("button", { name: "Play", exact: true }).last().waitFor(); await page.waitForTimeout(800); };
    const play = (page: Page) => page.getByRole("button", { name: "Play", exact: true }).last().tap({ timeout: 4000 }).catch(() => {});
    const now = (page: Page) => page.evaluate((s) => {
      const el = document.querySelector<HTMLAudioElement>(s)!;
      return { at: Math.round(el.currentTime * 10) / 10, paused: el.paused, src: decodeURIComponent(el.src) };
    }, AUDIO);
    const sounding = (page: Page, url: string) => page.waitForFunction(([s, u]) => {
      const el = document.querySelector<HTMLAudioElement>(s)!;
      return !el.paused && el.currentTime > 0.3 && decodeURIComponent(el.src).includes(u);
    }, [AUDIO, url] as const, { timeout: 12_000 }).then(() => true, () => false);
    const toEnd = (page: Page) => page.evaluate((s) => {
      const el = document.querySelector<HTMLAudioElement>(s)!;
      el.muted = true;
      el.currentTime = el.duration - 0.5;
    }, AUDIO);
    const press = (page: Page, action: string) => page.evaluate(`window.lock[${JSON.stringify(action)}]()`);

    {
      const { context, page, starts } = await open({});
      await go(page); await play(page); await sounding(page, a.audioUrl);
      await toEnd(page);
      check("one recitation ends and the next plays by itself", await sounding(page, b.audioUrl));
      await page.waitForTimeout(1200);
      check("and the next is counted as a play, once", starts.join() === "a,b", starts);
      await context.close();
    }
    {
      const { context, page, starts } = await open({});
      await go(page); await play(page); await sounding(page, a.audioUrl);
      await press(page, "nexttrack"); await sounding(page, b.audioUrl); await page.waitForTimeout(1200);
      check("Next on the lock screen is counted too, once", starts.join() === "a,b", starts);
      await context.close();
    }
    {
      const { context, page, net } = await open({ position: 40 }, [a.id]);
      const online = (on: boolean) => page.evaluate(`Object.defineProperty(navigator,"onLine",{configurable:true,get:()=>${on}});1`);
      net.mode = "off";
      await go(page); await online(false); await play(page); await page.waitForTimeout(1500);
      check("no signal: it doesn't play (control)", (await now(page)).at < 1 || (await now(page)).paused);
      net.mode = "on"; await online(true);
      await play(page);
      check("signal back: one tap on Play and it sounds", await sounding(page, a.audioUrl));
      const at = (await now(page)).at;
      check("from where it was left", at >= 39 && at < 60, at);
      await context.close();
    }
    {
      const { context, page, net } = await open({ position: 40 }, [a.id]);
      net.mode = "off";
      await go(page); await page.evaluate('Object.defineProperty(navigator,"onLine",{configurable:true,get:()=>false});1');
      await play(page); await page.waitForTimeout(1200);
      net.mode = "on";
      await press(page, "play");
      check("and Play on the lock screen brings it back too", await sounding(page, a.audioUrl));
      await context.close();
    }
    {
      const { context, page, net } = await open({ index: 1, position: 60 });
      net.mode = "held";
      await go(page);
      await press(page, "previoustrack"); await page.waitForTimeout(300);
      net.mode = "on"; await page.waitForTimeout(2500);
      const first = await now(page);
      check("Previous on a cold open starts this one over", first.src.includes(b.audioUrl) && first.at < 5, first.at);
      await press(page, "previoustrack");
      check("and again: the one before", await sounding(page, a.audioUrl));
      const second = await now(page);
      check("from its beginning, not the other's place", second.at < 15, second.at);
      await context.close();
    }
    {
      const { context, page } = await open({ index: 1, repeat: "all", shuffle: true });
      await go(page); await play(page); await sounding(page, b.audioUrl);
      // Draws the one that is ending to the front of the new lap.
      await page.evaluate("Math.random=()=>0;1");
      await toEnd(page);
      check("Shuffle with Repeat all goes round, not back to the one that ended", await sounding(page, a.audioUrl), (await now(page)).paused ? "stopped" : "");
      await context.close();
    }
    {
      const { context, page } = await open({ index: 1, repeat: "all" });
      await go(page); await play(page); await sounding(page, b.audioUrl);
      const inEnded = page.evaluate((s) => new Promise<string>((done) => {
        const el = document.querySelector<HTMLAudioElement>(s)!;
        el.addEventListener("ended", () => done(decodeURIComponent(el.src)), { once: true });
      }), AUDIO);
      await toEnd(page);
      check("Repeat all starts the new lap inside `ended`, for a locked phone", (await inEnded).includes(a.audioUrl));
      check("and it sounds", await sounding(page, a.audioUrl));
      await context.close();
    }
  } finally {
    await clean();
    await browser.close();
    await prisma.$disconnect();
  }
  console.log(failed ? `\n${failed} failed` : "\nall passed");
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
