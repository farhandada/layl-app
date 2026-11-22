/**
 * Launches Playwright's WebKit for the phone tests, awake.
 *
 * Found Nov 22 2026: with the Mac idle (18 minutes with no input, macOS
 * reporting the user inactive), Playwright's WebKit refused every click —
 * "<html> intercepts pointer events" — on the app and on a bare page holding
 * one button alike, while the page's own `elementsFromPoint` found the
 * element. `pnpm test:library` and `pnpm test:targets` then failed with a
 * 30-second timeout that read as an app bug. Declaring user activity
 * (`caffeinate -u`) cleared it at once; sleeping the display on purpose did
 * not bring it back, so idleness rather than a dark screen is the trigger as
 * far as was measured.
 *
 * So each test declares activity before it starts and then proves a click
 * lands on a bare page; if it still doesn't, it stops at once and says so,
 * rather than failing somewhere inside the app with a reason that blames it.
 */
import { execFileSync } from "node:child_process";
import { webkit, type Browser, type LaunchOptions } from "playwright";

export async function launchWebKit(options: LaunchOptions = {}): Promise<Browser> {
  if (process.platform === "darwin") {
    try {
      execFileSync("caffeinate", ["-u", "-t", "2"]);
    } catch {
      /* not fatal: the check below says whether it mattered */
    }
  }
  const browser = await webkit.launch(options);
  const page = await browser.newPage();
  try {
    await page.setContent(`<button id="b" style="margin:40px;padding:20px">Tap</button>`);
    await page.locator("#b").click({ timeout: 3000 });
  } catch {
    await browser.close();
    throw new Error(
      "Playwright's WebKit refuses a click on a bare page, so every check after this would fail for that reason. " +
        "Seen when the Mac has been idle: move the mouse or run `caffeinate -u -t 5`, then run the test again.",
    );
  } finally {
    await page.close().catch(() => {});
  }
  return browser;
}
