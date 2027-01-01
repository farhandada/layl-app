/**
 * Hunts for page errors: walks the built app the ways a phone does and prints
 * anything that reaches `window`'s "error" or "unhandledrejection", which is
 * what Usage counts as "Page error" (components/usage-watch.tsx).
 *
 * Written Dec 21 2026: 42 had been counted in thirteen days with nothing to
 * say what they were. Against a production build, since dev has no hashed
 * chunks to lose and its own errors:
 *
 *   pnpm build && pnpm start -p 3100, then pnpm test:page-errors
 *
 * Each walk is its own phone, five at a time: seventeen at once on a busy Mac
 * all timed out on their first page (Dec 31 2026).
 */
import "dotenv/config";
import { devices, type Browser, type Page, type Route } from "playwright";
import { whyNot } from "../lib/build-check";
import { SESSION_COOKIE, createSessionToken } from "../lib/auth";
import { prisma } from "../lib/prisma";
import { launchWebKit } from "./webkit-ready";

const BASE = process.env.PHONE_BASE_URL ?? "http://localhost:3100";
let failed = 0;
/** `pnpm test:page-errors update` walks only the names holding that word. */
const only = process.argv[2];

async function phone(browser: Browser, token: string): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext({ ...devices["iPhone 15 Pro"], baseURL: BASE, serviceWorkers: "block" });
  await context.addCookies([
    { name: SESSION_COOKIE, value: token, url: BASE },
    { name: "tz", value: encodeURIComponent("America/Chicago"), url: BASE },
  ]);
  const errors: string[] = [];
  // Playwright checks a click's target from inside the page, and its own check can throw there.
  await context.exposeFunction("__caught", (line: string) => void (line.includes("expectHitTarget") || errors.push(line)));
  await context.addInitScript({
    content: `
      window.__name = (f) => f;
      const say = (k, e) => window.__caught(k + " " + (e && e.name || "") + ": " + (e && e.message || e) + " @ " + String(e && e.stack || "").split("\\n").slice(0, 3).join(" < ").slice(0, 300));
      addEventListener("error", (e) => say("error", e.error || e.message));
      addEventListener("unhandledrejection", (e) => say("rejection", e.reason));`,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  return { page, errors };
}

const tab = (page: Page, href: string) => page.locator(`nav a[href="${href}"]`).last().click({ force: true });
const rest = (page: Page, ms: number) => page.waitForTimeout(ms);

function must(ok: boolean, what: string) {
  if (!ok) throw new Error(what);
}
async function refuse(page: Page, how: (r: Route) => Promise<void>) {
  const asked = { n: 0 };
  await page.route("**/_next/static/**", (r) => (asked.n++, how(r)));
  return asked;
}
const toastSays = (page: Page, text: string) => page.locator('[role="status"]').getByText(text).waitFor({ timeout: 4000 });
const sounding = (page: Page) => page.evaluate(() => [...document.querySelectorAll("audio")].some((a) => !a.paused && a.currentTime > 0));

/** One turn of Discover's feed by a finger (scripts/test-discover-return.ts). */
async function swipeUp(page: Page) {
  await page.evaluate(async () => {
    const pager = document.querySelector<HTMLElement>("[data-pager]")!;
    const at = (type: string, y: number) =>
      pager.dispatchEvent(new PointerEvent(type, { pointerId: 9, pointerType: "touch", isPrimary: true, clientX: 190, clientY: y, bubbles: true }));
    at("pointerdown", 480);
    for (let i = 1; i <= 10; i++) {
      at("pointermove", 480 - 30 * i);
      await new Promise((r) => setTimeout(r, 12));
    }
    at("pointerup", 180);
  });
  await rest(page, 700);
}
const onScreen = (page: Page) =>
  page.evaluate(() => {
    const el = document.elementFromPoint(120, 520);
    return [...document.querySelectorAll('[data-pager] a[href^="/reciter/"]')].map((a) => a.getBoundingClientRect().top + "|" + a.textContent).join() + (el?.textContent ?? "");
  });

async function withoutFiles(page: Page, how: (r: Route) => Promise<void>) {
  await page.goto("/surah/55");
  await rest(page, 2500);
  const asked = await refuse(page, how);
  await page.getByRole("button", { name: /^Play / }).first().click();
  await page.waitForFunction(() => [...document.querySelectorAll("audio")].some((a) => !a.paused && a.currentTime > 0), undefined, { timeout: 8000 });
  await page.getByRole("button", { name: "Open now playing" }).click();
  await toastSays(page, "Couldn’t open. Try again.");
  must(asked.n > 0, "no file was asked for, so nothing was tested");
  must((await page.locator("nav a").count()) >= 5, "the tabs are gone");
  must(await sounding(page), "the recitation stopped");
  await page.unroute("**/_next/static/**");
  await rest(page, 800);
  await page.getByRole("button", { name: "Open now playing" }).click();
  await page.getByRole("button", { name: "Close now playing" }).waitFor();
  must(await sounding(page), "the recitation stopped on the second try");
}

const WALKS: Record<string, (page: Page) => Promise<void>> = {
  "every tab and back": async (page) => {
    await page.goto("/");
    for (const href of ["/search", "/library", "/discover", "/", "/add", "/"]) {
      await tab(page, href);
      await rest(page, 1200);
    }
    await page.goto("/account");
    await rest(page, 1000);
    await page.goBack();
    await rest(page, 1000);
  },
  "tabs faster than they load": async (page) => {
    await page.goto("/");
    for (let i = 0; i < 4; i++) {
      for (const href of ["/search", "/discover", "/library", "/"]) {
        await tab(page, href);
        await rest(page, 90);
      }
    }
    await rest(page, 1500);
  },
  "Discover, swiped and left": async (page) => {
    await page.goto("/discover");
    await rest(page, 3500);
    const first = await onScreen(page);
    for (let i = 0; i < 5; i++) await swipeUp(page);
    must((await onScreen(page)) !== first, "the feed never turned, so nothing was tested");
    await page.mouse.click(196, 330);
    await rest(page, 900);
    await tab(page, "/library");
    await rest(page, 400);
    await tab(page, "/discover");
    await rest(page, 1500);
  },
  // A dropped signal, and a deploy: its image no longer holds the old
  // build's files while phones still run that build. Until Dec 21 2026 a tap
  // on the mini player then replaced the whole app with Next's "This page
  // couldn't load" and stopped the recitation (components/late-part.tsx).
  "the player's file refused, then back": (page) => withoutFiles(page, (r) => r.abort()),
  "the player's file gone, as after a deploy, then back": (page) => withoutFiles(page, (r) => r.fulfill({ status: 404, body: "" })),
  "a menu row's file refused, then back": async (page) => {
    await page.goto("/surah/55");
    await rest(page, 2500);
    const asked = await refuse(page, (r) => r.abort());
    await page.getByRole("button", { name: /^More options/ }).first().click();
    await rest(page, 1200);
    await page.getByText("Credits", { exact: true }).last().click();
    await toastSays(page, "Couldn’t open. Try again.");
    must(asked.n > 0, "no file was asked for, so nothing was tested");
    must((await page.getByText("Couldn’t load this").count()) === 0, "the screen is gone");
    await page.unroute("**/_next/static/**");
    await rest(page, 800);
    await page.getByRole("button", { name: /^More options/ }).first().click();
    await rest(page, 1200);
    await page.getByText("Credits", { exact: true }).last().click();
    await page.locator('[role="dialog"]').first().waitFor();
  },
  "no signal: tabs, play, Discover": async (page) => {
    await page.goto("/");
    await rest(page, 2500);
    await page.context().setOffline(true);
    for (const href of ["/search", "/library", "/discover", "/"]) {
      await tab(page, href).catch(() => {});
      await rest(page, 900);
    }
    await page.context().setOffline(false);
    await rest(page, 1500);
  },
};

/**
 * An update, as a phone meets it (Jan 1 2027; lib/build-check.ts `askWhyNot`):
 * going out, the server holds every request but /api/build, which answers 502;
 * after, the old build's files are gone and /api/build names another build.
 * What isn't an update keeps its old words, which is half of these walks.
 */
type Server = { build: "down" | "new" | "same" | "refused"; files?: "gone" | "held" | "refused"; pages?: "held" | "502" };
async function server(page: Page, now: Server) {
  const held: (() => void)[] = [];
  await page.route("**/*", async (r) => {
    const { pathname } = new URL(r.request().url());
    const wait = () => new Promise<void>((go) => held.push(go));
    // The page loading afresh is the new build's, which has its files.
    if (r.request().isNavigationRequest()) Object.assign(now, { build: "same", files: undefined, pages: undefined });
    const gone = (status: number) => r.fulfill({ status, body: "" });
    try {
      if (pathname === "/api/build") {
        if (now.build === "down") return await gone(502);
        if (now.build === "refused") return await r.abort();
        if (now.build === "new") return await r.fulfill({ status: 200, contentType: "application/json", body: '{"build":"another-build"}' });
      } else if (pathname.startsWith("/_next/static/")) {
        if (now.files === "gone") return await gone(404);
        if (now.files === "refused") return await r.abort();
        if (now.files === "held") await wait();
      } else if (r.request().headers()["rsc"]) {
        if (now.pages === "held") await wait();
        if (now.pages === "502") return await gone(502);
      }
      await r.fallback();
    } catch {
      // The page left while its request was held.
    }
  });
  return {
    /** The server as it is from here on; what was held is answered by it. */
    becomes: (next: Server) => {
      Object.assign(now, { files: undefined, pages: undefined }, next);
      held.splice(0).forEach((go) => go());
    },
  };
}
const mark = (page: Page) => page.evaluate(() => void ((window as unknown as { __same: boolean }).__same = true));
const samePage = (page: Page) => page.evaluate(() => Boolean((window as unknown as { __same?: boolean }).__same));
const says = (page: Page, text: string, timeout = 6000) => page.getByText(text, { exact: true }).first().waitFor({ timeout });
const silent = async (page: Page, text: string | RegExp) => must((await page.getByText(text).count()) === 0, `it says "${text}"`);
/** /library, its files in hand, sounding or not; then whatever the server becomes. */
async function library(page: Page, play: boolean) {
  await page.goto(play ? "/surah/55" : "/library");
  await rest(page, 2500);
  if (play) {
    await page.getByRole("button", { name: /^Play / }).first().click();
    await page.waitForFunction(() => [...document.querySelectorAll("audio")].some((a) => !a.paused && a.currentTime > 0), undefined, { timeout: 8000 });
    await tab(page, "/library");
    await page.waitForURL("**/library");
    await rest(page, 1500);
  }
  await mark(page);
}
const openReciters = (page: Page) => page.locator('a[href="/reciters"]').first().click();
/** Playing with the server already so: Play fetches the player's file ahead of the tap. */
async function playingWith(page: Page, now: Server) {
  await page.goto("/surah/55");
  await rest(page, 2500);
  await server(page, now);
  await page.getByRole("button", { name: /^Play / }).first().click();
  await page.waitForFunction(() => [...document.querySelectorAll("audio")].some((a) => !a.paused && a.currentTime > 0), undefined, { timeout: 8000 });
  await mark(page);
}
const openPlayer = (page: Page) => page.getByRole("button", { name: "Open now playing" }).click();

const UPDATES: Record<string, (page: Page) => Promise<void>> = {
  "after an update, a screen opens by itself on the new build": async (page) => {
    await library(page, false);
    await server(page, { build: "new", files: "gone" });
    await openReciters(page);
    await page.waitForFunction(() => !(window as unknown as { __same?: boolean }).__same, undefined, { timeout: 8000 }).catch(() => must(false, "the new build was never loaded"));
    await rest(page, 1500);
    await silent(page, "Couldn’t load this");
  },
  "after an update, under a recitation: Layl was updated, and Reload": async (page) => {
    await library(page, true);
    await server(page, { build: "new", files: "gone" });
    await openReciters(page);
    await says(page, "Layl was updated");
    await rest(page, 1500);
    must((await samePage(page)) && (await sounding(page)), "the recitation stopped unasked");
    await page.getByRole("button", { name: "Reload" }).click();
    await rest(page, 2500);
    must(!(await samePage(page)), "Reload didn't reload");
  },
  "after an update, the player: a word with Reload": async (page) => {
    await playingWith(page, { build: "new", files: "gone" });
    await openPlayer(page);
    await toastSays(page, "Layl was updated");
    must(await sounding(page), "the recitation stopped");
    const box = await page.getByRole("button", { name: "Reload" }).boundingBox();
    must(Boolean(box && box.height >= 44 && box.width >= 44), `Reload is ${box?.width}×${box?.height}`);
    await page.getByRole("button", { name: "Reload" }).click();
    await rest(page, 2500);
    must(!(await samePage(page)), "Reload didn't reload");
  },
  "while one goes out, a screen: Layl is updating, then it opens": async (page) => {
    await library(page, false);
    const s = await server(page, { build: "down", files: "held", pages: "held" });
    await openReciters(page);
    await says(page, "Layl is updating");
    must((await page.locator("nav a").count()) >= 5, "the tabs are gone");
    s.becomes({ build: "same" });
    await page.locator("[data-held-screen]").waitFor({ state: "detached", timeout: 8000 });
    await page.waitForURL("**/reciters");
    await rest(page, 1500);
    await silent(page, "Couldn’t load this");
  },
  "while one goes out, the tab you are on takes the notice away": async (page) => {
    await library(page, false);
    await server(page, { build: "down", files: "held", pages: "held" });
    await page.locator('a[href^="/library/"]').first().click();
    await says(page, "Layl is updating");
    await page.goBack().catch(() => {});
    await page.locator("[data-held-screen]").waitFor({ state: "detached", timeout: 3000 });
  },
  "one goes out and comes back under a recitation: it plays on": async (page) => {
    await library(page, true);
    const s = await server(page, { build: "down", files: "held", pages: "held" });
    await openReciters(page);
    await says(page, "Layl is updating");
    must(await sounding(page), "the recitation stopped");
    s.becomes({ build: "new", pages: "502" });
    await says(page, "Layl was updated");
    await rest(page, 1500);
    must((await samePage(page)) && (await sounding(page)), "the recitation stopped");
    await page.getByRole("button", { name: "Reload" }).waitFor();
  },
  "while one goes out, the player: try again in a minute": async (page) => {
    await playingWith(page, { build: "down", files: "held" });
    await openPlayer(page);
    await toastSays(page, "Layl is updating. Try again in a minute.");
    must(await sounding(page), "the recitation stopped");
  },
  "not an update, files gone on the same build: the old words": async (page) => {
    await library(page, false);
    await server(page, { build: "same", files: "gone" });
    await openReciters(page);
    await says(page, "Couldn’t load this");
    await silent(page, /Layl (is|was) upd/);
  },
  "not an update, no signal: the old words": async (page) => {
    await library(page, false);
    await server(page, { build: "refused", files: "refused" });
    await openReciters(page);
    await says(page, "Couldn’t load this");
    await silent(page, /Layl (is|was) upd/);
  },
  "not an update, a slow server: nothing said": async (page) => {
    await library(page, false);
    await server(page, { build: "same", pages: "held" });
    await openReciters(page);
    await rest(page, 7000);
    await silent(page, /Layl (is|was) upd/);
    await silent(page, "Couldn’t");
  },
};

function answers() {
  const own = "a";
  const is = (want: string, status: number, body: unknown, redirected = false) => {
    const got = whyNot(status, redirected, body, own);
    if (got !== want) failed++;
    console.log(`${got === want ? "ok  " : "FAIL"}  /api/build ${status} ${JSON.stringify(body)}${redirected ? " redirected" : ""} is ${want}${got === want ? "" : `, not ${got}`}`);
  };
  is("same", 200, { build: "a" });
  is("updated", 200, { build: "b" });
  is("unknown", 200, null);
  is("unknown", 200, { build: "b" }, true);
  for (const s of [401, 404, 500]) is("unknown", s, null);
  for (const s of [502, 503, 504]) is("updating", s, null);
}

async function main() {
  const tester = await prisma.account.findFirst({ where: { name: "Dev tester", role: "listener" } });
  if (!tester) throw new Error("No Dev tester here: open localhost:3000/api/dev/as?role=tester once under pnpm dev.");
  const token = await createSessionToken("listener", tester.id);
  await prisma.$disconnect();
  answers();
  const browser = await launchWebKit();
  // The control: a planted error has to be heard, or a clean run means nothing.
  const control = await phone(browser, token);
  await control.page.goto("/library");
  await control.page.evaluate(() => {
    void Promise.reject(new Error("planted"));
    setTimeout(() => { throw new Error("planted too"); }, 0);
  });
  await rest(control.page, 300);
  const heard = control.errors.filter((e) => e.includes("planted")).length;
  console.log(`${heard === 2 ? "ok  " : "FAIL"}  a planted error is heard  (${heard} of 2)`);
  if (heard !== 2) failed++;
  await control.page.context().close();
  const waiting = Object.entries({ ...WALKS, ...UPDATES }).filter(([name]) => !only || name.includes(only));
  const walkOn = async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const [name, walk] = next;
      const { page, errors } = await phone(browser, token);
      let stopped = "";
      await walk(page).catch((err) => (stopped = String((err as Error).message).split("\n")[0]));
      const ok = errors.length === 0 && !stopped;
      if (!ok) failed++;
      console.log(`${ok ? "ok  " : "FAIL"}  ${name}${stopped ? `  (walk stopped: ${stopped})` : ""}`);
      for (const [line, n] of Map.groupBy(errors, (e) => e)) console.log(`        ${n.length}× ${line}`);
      await page.context().close();
    }
  };
  await Promise.all(Array.from({ length: 5 }, walkOn));
  await browser.close();
  console.log(failed ? `\n${failed} failed` : "\nall passed");
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
