/**
 * A phone that travels tells its reminders so when the app is next brought
 * back, not only when the page next loads (components/time-zone-cookie.tsx).
 * iOS keeps the app loaded for days, so a phone that flew went on being
 * reminded in the zone it left (Dec 29 2026). The dev server must be up.
 */
import "dotenv/config";
import { launchWebKit } from "./webkit-ready";
import { SESSION_COOKIE, createSessionToken } from "../lib/auth";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";

async function main() {
  const browser = await launchWebKit();
  const context = await browser.newContext({ timezoneId: "America/Chicago" });
  await context.addCookies([{ name: SESSION_COOKIE, value: await createSessionToken("admin", "owner"), url: BASE }]);
  // A subscribed phone, and a zone the test can move under a loaded page.
  await context.addInitScript({
    content: `
      window.__zone = "America/Chicago";
      const real = Intl.DateTimeFormat.prototype.resolvedOptions;
      Intl.DateTimeFormat.prototype.resolvedOptions = function () { return { ...real.call(this), timeZone: window.__zone }; };
      const sub = { endpoint: "https://web.push.apple.com/test", toJSON: () => ({ endpoint: "https://web.push.apple.com/test", keys: { p256dh: "x", auth: "y" } }) };
      ServiceWorkerContainer.prototype.getRegistration = async () => ({ pushManager: { getSubscription: async () => sub } });
    `,
  });
  const page = await context.newPage();
  const sent: string[] = [];
  await page.route("**/api/push/subscription", (route) => {
    const body = route.request().postDataJSON() as { zoneOnly?: boolean; timeZone: string } | null;
    if (body?.zoneOnly) sent.push(body.timeZone);
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto(BASE, { waitUntil: "load" });
  // Polled, not slept. Development mounts twice, so the first may go twice.
  const until = async (zone: string) => {
    for (let i = 0; i < 50 && !sent.includes(zone); i++) await page.waitForTimeout(100);
  };
  await until("America/Chicago");
  await page.waitForTimeout(500);
  const opened = [...new Set(sent)].join();
  await page.evaluate("window.__zone = 'Europe/London'; document.dispatchEvent(new Event('visibilitychange'))");
  await until("Europe/London");
  await page.evaluate("document.dispatchEvent(new Event('visibilitychange'))");
  await page.waitForTimeout(800);
  await browser.close();
  const ok = opened === "America/Chicago" && sent.filter((z) => z === "Europe/London").length === 1;
  console.log(`${ok ? "ok  " : "FAIL"}  back in the app in a new zone: told once, without a reload   (${sent.join(", ") || "nothing sent"})`);
  if (!ok) process.exitCode = 1;
}
void main();
