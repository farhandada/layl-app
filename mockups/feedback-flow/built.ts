// The built feedback flow on the local production server (:3100), with a
// throwaway tester and notes deleted after:
//   set -a; . ./.env; set +a; npx tsx --conditions=react-server mockups/feedback-flow/built.ts
import "dotenv/config";
import { devices, type Browser } from "playwright";
import { launchWebKit } from "../../scripts/webkit-ready";
import { createSessionToken, SESSION_COOKIE } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { createTester } from "@/lib/testers";

const B = "http://localhost:3100";
const out = (n: string) => `mockups/feedback-flow/built-${n}.png`;

async function page(b: Browser, token: string, width = 393) {
  const ctx = await b.newContext({ ...devices["iPhone 15"], viewport: { width, height: 852 } });
  await ctx.addCookies([
    { name: SESSION_COOKIE, value: token, url: B },
    { name: "tz", value: encodeURIComponent("America/Chicago"), url: B },
  ]);
  return ctx.newPage();
}

(async () => {
  const t = await createTester("Sara K.");
  // A picture chosen: past the first-open tour.
  await prisma.account.update({ where: { id: t.id }, data: { avatar: "emblem:crescent:gold" } });
  const now = Date.now();
  const at = (h: number) => new Date(now - h * 3600_000);
  await prisma.feedback.createMany({
    data: [
      { accountId: t.id, fromName: "Sara K.", kind: "feature", message: "Loop one ayah while memorising", status: "done", reply: "It's in the player's ⋮ now", readAt: at(40), changedAt: at(1), createdAt: at(50) },
      { accountId: t.id, fromName: "Sara K.", kind: "problem", message: "Discover stopped after I came back from Instagram", status: "looking", readAt: at(20), changedAt: at(20), seenAt: at(10), createdAt: at(30) },
      { accountId: t.id, fromName: "Sara K.", kind: "reciter", message: "Yasser Al-Dosari\nhttps://www.youtube.com/watch?v=abc123", createdAt: at(2) },
      { accountId: t.id, fromName: "Sara K.", kind: "feature", message: "Dark lock screen artwork", readAt: at(3), createdAt: at(4) },
    ],
  });
  const b = await launchWebKit();
  try {
    const tp = await page(b, await createSessionToken("listener", t.id));
    await tp.goto(`${B}/`);
    await tp.waitForTimeout(2500);
    await tp.getByRole("button", { name: "Close" }).first().click({ timeout: 1500 }).catch(() => {});
    await tp.screenshot({ path: out("1-home"), clip: { x: 0, y: 0, width: 393, height: 200 } });
    await tp.getByRole("button", { name: /Feedback/ }).click();
    await tp.waitForTimeout(900);
    await tp.screenshot({ path: out("2-composer") });
    await tp.getByRole("link", { name: /Yours/ }).click();
    await tp.waitForTimeout(2500);
    await tp.screenshot({ path: out("3-yours") });
    const narrow = await page(b, await createSessionToken("listener", t.id), 375);
    await narrow.goto(`${B}/`);
    await narrow.waitForTimeout(2500);
    await narrow.getByRole("button", { name: "Close" }).first().click({ timeout: 1500 }).catch(() => {});
    await narrow.getByRole("button", { name: /Feedback/ }).click();
    await narrow.waitForTimeout(900);
    const fits = await narrow.evaluate(() => {
      const a = [...document.querySelectorAll('a[href="/account/feedback"]')].pop() as HTMLElement | undefined;
      return a ? a.getBoundingClientRect().right <= window.innerWidth : false;
    });
    console.log("375pt: Yours fits beside the tabs:", fits);
    await narrow.screenshot({ path: out("2b-composer-375"), clip: { x: 0, y: 0, width: 375, height: 200 } });

    const op = await page(b, await createSessionToken("admin"));
    await op.goto(`${B}/account/settings`);
    await op.waitForTimeout(2500);
    await op.screenshot({ path: out("4-settings") });
    await op.goto(`${B}/account/feedback`);
    await op.waitForTimeout(2500);
    await op.screenshot({ path: out("5-owner-list") });
    await op.getByText("Dark lock screen artwork").first().click();
    await op.waitForTimeout(900);
    await op.screenshot({ path: out("6-owner-sheet") });
    const dark = await prisma.feedback.findFirst({ where: { accountId: t.id, message: "Yasser Al-Dosari\nhttps://www.youtube.com/watch?v=abc123" } });
    console.log("unopened note still unread after the list rendered:", dark?.readAt === null);
  } finally {
    await b.close();
    await prisma.feedback.deleteMany({ where: { accountId: t.id } });
    await prisma.account.delete({ where: { id: t.id } });
    await prisma.$disconnect();
  }
})();
