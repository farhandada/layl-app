/**
 * Notifications end with the sign-in they belonged to, and the screens kept
 * for no signal open with none (Dec 22 2026):
 *
 *   PHONE_BASE_URL=http://localhost:3100 pnpm test:signout
 *
 * Against a production build, since no worker registers in development. In
 * Chromium: Playwright's WebKit empties the Cache API on every load. Neither
 * has a push service here, so the phone's subscription is a stand-in; the
 * row, the routes and the worker are the real ones. Throwaway people only.
 */
import "dotenv/config";
import { chromium, devices, type Page } from "playwright";
import { SESSION_COOKIE, createSessionToken } from "../lib/auth";
import { prisma } from "../lib/prisma";

const BASE = process.env.PHONE_BASE_URL ?? "http://localhost:3100";
const ENDPOINT = "https://example.test/push/signout";
let failed = 0;
function check(label: string, ok: boolean, detail: unknown = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(62)} ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
}

async function main() {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const clean = () => prisma.account.deleteMany({ where: { name: { startsWith: "Signouttest" } } });
  await clean();
  try {
    const [a, b] = await Promise.all(["A", "B"].map((n) => prisma.account.create({ data: { name: `Signouttest ${n}`, role: "listener", avatar: "emblem:crescent:gold", profileNoticeAt: new Date() } })));
    const open = async (id: string, push: boolean) => {
      const context = await browser.newContext({ ...devices["iPhone 15 Pro"] });
      await context.addCookies([{ name: SESSION_COOKIE, value: await createSessionToken("listener", id), url: BASE }]);
      if (push) await context.addInitScript(`{const sub={endpoint:${JSON.stringify(ENDPOINT)},unsubscribe:async()=>{sessionStorage.setItem("gone","1");return true},toJSON:()=>({endpoint:${JSON.stringify(ENDPOINT)}})};
        PushManager.prototype.getSubscription=async()=>sessionStorage.getItem("gone")?null:sub}`);
      return { context, page: await context.newPage() };
    };
    const ready = async (page: Page) => { await page.evaluate("navigator.serviceWorker.ready.then(()=>1)"); await page.reload(); await page.waitForTimeout(500); };
    const row = () => prisma.pushSubscription.count({ where: { endpoint: ENDPOINT } });
    const subscribe = (accountId: string) => prisma.pushSubscription.create({ data: { accountId, endpoint: ENDPOINT, p256dh: "x", auth: "y", timeZone: "America/Chicago" } });

    {
      await subscribe(a.id);
      const { context, page } = await open(a.id, true);
      await page.goto(`${BASE}/account/settings`); await ready(page);
      check("signed in, the subscription stands (control)", (await row()) === 1);
      await page.getByRole("button", { name: /^(Log|Sign) out$/ }).last().click();
      await page.getByRole("dialog").getByRole("button", { name: /(Log|Sign) out/ }).click();
      await page.waitForURL(/login/, { timeout: 15_000 });
      check("signing out ends it on the server", (await row()) === 0);
      check("and on the phone", (await page.evaluate("sessionStorage.getItem('gone')")) === "1");
      await context.close();
      await prisma.pushSubscription.deleteMany({ where: { endpoint: ENDPOINT } });
    }
    // Left by someone whose sign-in ran out rather than was ended.
    for (const [who, id, stays] of [["someone else", b.id, false], ["the same person", a.id, true]] as const) {
      await subscribe(a.id);
      const { context, page } = await open(id, true);
      await page.goto(`${BASE}/`); await ready(page);
      await page.goto(`${BASE}/joined`); await page.waitForURL((u) => u.pathname === "/", { timeout: 15_000 });
      const gone = (await page.evaluate("sessionStorage.getItem('gone')")) === "1";
      check(`${who} signing in on it ${stays ? "keeps theirs" : "stops the last one's"}`, gone !== stays);
      await context.close();
      await prisma.pushSubscription.deleteMany({ where: { endpoint: ENDPOINT } });
    }

    // No signal, with something downloaded.
    {
      const { context, page } = await open(a.id, false);
      const said = (text: string) => page.getByText(text, { exact: true }).first().waitFor({ timeout: 6000 }).then(() => true, () => false);
      await page.goto(`${BASE}/`); await ready(page);
      await page.evaluate(`caches.open("layl-downloads").then(c=>c.put(location.origin+"/x.mp3",new Response("a",{headers:{"content-length":"1"}}))).then(()=>localStorage.setItem("layl:downloads-meta","{}"))`);
      await page.reload();
      await page.waitForFunction(`caches.keys().then(async ks=>{for(const k of ks){if(!k.startsWith("recitations-"))continue;if(await (await caches.open(k)).match("/library/downloaded?kept-tap=1"))return true}return false})`, null, { timeout: 15_000 }).catch(() => null);
      await page.waitForTimeout(500);
      await context.setOffline(true);
      await page.goto(`${BASE}/library/downloaded`).catch(() => {});
      check("Downloaded opens with no signal", await said("Downloaded") && !(await page.getByText("You're offline").count()));
      await page.goto(`${BASE}/`); await page.waitForTimeout(1500);
      // A mark on the window: still there, the page (and what is playing in
      // it) was never reloaded.
      await page.evaluate("window.stayed=1");
      await page.locator('nav a[href="/library"]').last().click();
      await page.waitForURL(/\/library$/, { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(800);
      check("a tap on Library opens it", /\/library$/.test(page.url()) && !(await page.getByText("You're offline").count()));
      await page.locator('a[href="/library/downloaded"]').first().click({ timeout: 5000 }).catch(() => {});
      await page.waitForURL(/downloaded/, { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(800);
      check("then Downloaded", /downloaded/.test(page.url()) && !(await page.getByText("You're offline").count()), page.url());
      check("with the page never reloaded, so what plays plays on", (await page.evaluate("window.stayed")) === 1);
      // What was kept is the last person's: none of it may outlast them.
      const kept = `(async()=>{const o=[];for(const k of await caches.keys())if(k.startsWith("recitations-"))for(const r of await (await caches.open(k)).keys())if(r.url.includes("/library"))o.push(r.url);return o})()`;
      check("both screens are kept, each twice (control)", ((await page.evaluate(kept)) as string[]).length === 4, await page.evaluate(kept));
      await context.setOffline(false);
      await page.goto(`${BASE}/account/settings`);
      await page.getByRole("button", { name: /^(Log|Sign) out$/ }).last().click();
      await page.getByRole("dialog").getByRole("button", { name: /(Log|Sign) out/ }).click();
      await page.waitForURL(/login/, { timeout: 15_000 });
      await page.waitForTimeout(1500);
      check("signing out drops every one of them", ((await page.evaluate(kept)) as string[]).length === 0, await page.evaluate(kept));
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
