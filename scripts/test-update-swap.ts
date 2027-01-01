/**
 * A real update, seen from four phones at once: two production builds of the
 * app, one stopped and the other started behind a stand-in for Caddy that
 * holds requests as deploy/Caddyfile does (and doesn't hold /api/build).
 *
 * scripts/test-page-errors.ts acts the same with made-up answers; this is
 * the one that showed what Next itself does when another build answers
 * (components/held-screen.tsx).
 *
 *   BUILD_ID=old pnpm build                     (here)
 *   BUILD_ID=new pnpm build                     (in a second copy)
 *   pnpm tsx scripts/test-update-swap.ts <the second copy>
 */
import "dotenv/config";
import { spawn, type ChildProcess } from "node:child_process";
import http from "node:http";
import { devices, type Page } from "playwright";
import { SESSION_COOKIE, createSessionToken } from "../lib/auth";
import { prisma } from "../lib/prisma";
import { launchWebKit } from "./webkit-ready";

const APP = 3131;
const DOOR = 3130;
const BASE = `http://localhost:${DOOR}`;
/** How long the server is away. Longer than a tap takes to be worth a word. */
const AWAY_MS = 9000;
const other = process.argv[2];
if (!other) throw new Error("Say where the second build is.");

let failed = 0;
function check(what: string, ok: boolean, saw = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${what}${saw ? `  (${saw})` : ""}`);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function door() {
  const pass = (req: http.IncomingMessage, res: http.ServerResponse, body: Buffer, since: number) => {
    const up = http.request({ host: "127.0.0.1", port: APP, path: req.url, method: req.method, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode ?? 502, r.headers);
      r.pipe(res);
    });
    up.on("error", () => {
      if (res.headersSent) return void res.destroy();
      if (req.url === "/api/build" || Date.now() - since > 60_000) return void res.writeHead(502).end();
      setTimeout(() => pass(req, res, body, since), 500);
    });
    up.end(body);
  };
  return http
    .createServer((req, res) => {
      const parts: Buffer[] = [];
      req.on("data", (d: Buffer) => parts.push(d)).on("end", () => pass(req, res, Buffer.concat(parts), Date.now()));
    })
    .listen(DOOR);
}

async function start(cwd: string): Promise<ChildProcess> {
  const p = spawn("node", ["node_modules/next/dist/bin/next", "start", "-p", String(APP)], { cwd, stdio: "ignore" });
  for (let i = 0; i < 60; i++) {
    if (await fetch(`http://127.0.0.1:${APP}/api/build`).then((r) => r.ok, () => false)) return p;
    await sleep(250);
  }
  throw new Error(`${cwd} never started`);
}

const sounding = (page: Page) => page.evaluate(() => [...document.querySelectorAll("audio")].some((a) => !a.paused && a.currentTime > 0));
const samePage = (page: Page) => page.evaluate(() => Boolean((window as unknown as { __same?: boolean }).__same));
const words = (page: Page) => page.evaluate(() => `${location.pathname}: ${(document.querySelector("[data-held-screen]") ?? document.querySelector("main"))?.textContent?.slice(0, 60)}`);
const sees = (page: Page, text: string, timeout: number) => page.getByText(text, { exact: true }).first().waitFor({ timeout }).then(() => true, () => false);
const reciters = (page: Page) => page.locator('a[href="/reciters"]').first().click();
/** The Reciters screen itself, not its grey shapes, an empty page or a notice. */
const opened = (page: Page) =>
  page
    .waitForFunction(() => location.pathname === "/reciters" && !document.querySelector("[data-held-screen]") && document.querySelectorAll('main a[href^="/reciter/"]').length > 0, undefined, { timeout: 15_000 })
    .then(() => true, () => false);

async function main() {
  const tester = await prisma.account.findFirst({ where: { name: "Dev tester", role: "listener" } });
  if (!tester) throw new Error("No Dev tester here: open localhost:3000/api/dev/as?role=tester once under pnpm dev.");
  const token = await createSessionToken("listener", tester.id);
  await prisma.$disconnect();
  const caddy = door();
  let app = await start(process.cwd());
  const browser = await launchWebKit();
  const phone = async (play: boolean) => {
    const context = await browser.newContext({ ...devices["iPhone 15 Pro"], baseURL: BASE, serviceWorkers: "block" });
    await context.addCookies([{ name: SESSION_COOKIE, value: token, url: BASE }]);
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    await page.goto(play ? "/surah/55" : "/library");
    await sleep(2500);
    if (play) {
      await page.getByRole("button", { name: /^Play / }).first().click();
      await page.waitForFunction(() => [...document.querySelectorAll("audio")].some((a) => !a.paused && a.currentTime > 0));
      await page.locator('nav a[href="/library"]').last().click({ force: true });
      await page.waitForURL("**/library");
      await sleep(1500);
    }
    await page.evaluate(() => void ((window as unknown as { __same: boolean }).__same = true));
    return page;
  };
  try {
    const [during, duringPlaying, after, afterPlaying] = await Promise.all([phone(false), phone(true), phone(false), phone(true)]);

    app.kill("SIGKILL");
    await sleep(500);
    await Promise.all([reciters(during), reciters(duringPlaying)]);
    const [a, b] = await Promise.all([sees(during, "Layl is updating", 6000), sees(duringPlaying, "Layl is updating", 6000)]);
    check("tapped while it goes out: Layl is updating", a, await words(during));
    check("the same under a recitation, which plays on", b && (await sounding(duringPlaying)), await words(duringPlaying));
    await sleep(AWAY_MS - 6000);
    app = await start(other);

    check("and the screen opens by itself on the new build", (await opened(during)) && !(await samePage(during)), await words(during));
    const told = await sees(duringPlaying, "Layl was updated", 12_000);
    check("under the recitation: Layl was updated", told, await words(duringPlaying));
    check("still playing, nothing reloaded", (await sounding(duringPlaying)) && (await samePage(duringPlaying)));
    await duringPlaying.getByRole("button", { name: "Reload" }).click().catch(() => {});
    check("Reload opens the screen that was tapped", (await opened(duringPlaying)) && !(await samePage(duringPlaying)), await words(duringPlaying));

    await Promise.all([reciters(after), reciters(afterPlaying)]);
    check("tapped just after, on the old version: it opens", await opened(after), await words(after));
    const told2 = await sees(afterPlaying, "Layl was updated", 8000);
    check("the same under a recitation: Layl was updated, still playing", told2 && (await sounding(afterPlaying)), await words(afterPlaying));
    await afterPlaying.getByRole("button", { name: "Reload" }).click().catch(() => {});
    check("and Reload opens it", await opened(afterPlaying), await words(afterPlaying));
  } finally {
    await browser.close();
    app.kill("SIGKILL");
    caddy.close();
  }
  console.log(failed ? `\n${failed} failed` : "\nall passed");
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
