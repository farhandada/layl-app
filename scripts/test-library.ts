/**
 * Library, walked the way a thumb walks it, in WebKit at iPhone size:
 *
 *   pnpm test:library            (the dev server must be running on :3000)
 *
 * Every check here is a thing that was broken or unasked-for when the owner
 * said "run through it, the back buttons, all of it" (Nov 2026), and each was
 * seen failing before its fix:
 *
 *   - + made "My Playlist #3" on the tap, with no name asked and no way out.
 *   - Back from a playlist you had just made went to Home, not Library: the
 *     new page had replaced Library in the phone's history (history.length
 *     did not grow across the +).
 *   - A long name ran off both edges and made the page 821px wide on a 390px
 *     phone.
 *   - The ⋮ on every row was a 36px target, and the title 36px tall.
 *   - Favorites, empty, said to tap a heart that rows no longer have.
 *
 * It signs in as the dev tester through /api/dev/as (dev server only), makes
 * its own playlists and removes every one it made, whether it passes, fails
 * or throws; it never touches a playlist it did not make.
 */
import { type Page } from "playwright";
import { launchWebKit } from "./webkit-ready";

const BASE = process.env.PHONE_BASE ?? "http://localhost:3000";
let failures = 0;
function check(label: string, ok: boolean, detail = "") {
  if (ok) console.log(`ok    ${label}`);
  else {
    failures++;
    console.error(`FAIL  ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

type Listed = { id: string; name: string; trackCount: number };
const listed = (page: Page) =>
  page.evaluate(() => fetch("/api/playlists").then((r) => r.json()).then((d) => d.playlists as Listed[]));
const path = (page: Page) => new URL(page.url()).pathname;
const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** Controls under 44px either way, as "label WxH". */
const small = (page: Page, scope = "main") =>
  page.evaluate(
    (sel) =>
      [...document.querySelectorAll(`${sel} button, ${sel} a`)]
        .map((e) => ({
          r: e.getBoundingClientRect(),
          l: (e.getAttribute("aria-label") || (e as HTMLElement).innerText || e.tagName).trim().replace(/\s+/g, " ").slice(0, 30),
        }))
        .filter((x) => x.r.width > 0 && x.r.height > 0 && (x.r.height < 44 || x.r.width < 44))
        .map((x) => `${x.l} ${Math.round(x.r.width)}x${Math.round(x.r.height)}`),
    scope,
  );
const settle = (page: Page, ms = 1300) => page.waitForTimeout(ms);

async function main() {
  const browser = await launchWebKit();
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    colorScheme: "dark",
    hasTouch: true,
  });
  const page = await context.newPage();
  let before: Listed[] = [];
  const hearted: string[] = [];

  try {
    await page.goto(`${BASE}/api/dev/as?role=tester`);
    before = await listed(page);
    const mine = async () => (await listed(page)).filter((p) => !before.some((b) => b.id === p.id));

    // Into Library by its tab, so there is a Home behind it to fall back to wrongly.
    await page.getByRole("link", { name: "Library" }).last().click();
    await settle(page);

    console.log("\n=== making a playlist ===");
    await page.getByRole("button", { name: "New playlist" }).first().click();
    await settle(page, 500);
    const box = page.getByRole("textbox", { name: "Playlist title" });
    check("+ asks for a name before making anything", (await box.count()) === 1 && (await mine()).length === 0);
    const offered = await box.inputValue();
    check("the box already holds the next free default name", /^My Playlist #\d+$/.test(offered), `holds "${offered}"`);
    await page.getByRole("button", { name: "Cancel" }).click();
    await settle(page, 700);
    check("Cancel makes nothing and stays on Library", (await mine()).length === 0 && path(page) === "/library", `${(await mine()).length} made, at ${path(page)}`);

    const depth = await page.evaluate(() => history.length);
    await page.getByRole("button", { name: "New playlist" }).first().click();
    await settle(page, 500);
    await box.fill("Walk test");
    await page.getByRole("button", { name: "Create" }).click();
    await settle(page, 2500);
    const made = (await mine()).find((p) => p.name === "Walk test");
    check("Create makes it under the name typed, and opens it", !!made && path(page) === `/library/${made?.id}`, `at ${path(page)}`);
    check(
      "the new playlist is added after Library in history, not in its place",
      (await page.evaluate(() => history.length)) === depth + 1,
      `history.length ${depth} -> ${await page.evaluate(() => history.length)}`,
    );
    await page.getByRole("button", { name: "Back" }).click();
    await settle(page, 1800);
    check("Back from a playlist just made goes to Library", path(page) === "/library", `went to ${path(page)}`);
    check(
      "and Library shows it",
      (await page.locator(`a[href="/library/${made?.id}"]`).count()) === 1,
      "no tile for it",
    );

    console.log("\n=== the playlist page ===");
    await page.locator(`a[href="/library/${made?.id}"]`).click();
    await settle(page);
    const title = page.locator('button[aria-label^="Rename"]');
    const long = "A very long playlist name that keeps going and going past what fits on one line of a phone";
    await title.click();
    await box.fill(long);
    await box.press("Enter");
    await settle(page, 1500);
    check("a long name stays inside the screen", (await sideways(page)) <= 1, `page is ${await sideways(page)}px wider than the phone`);
    check("and is kept whole", (await listed(page)).some((p) => p.name === long));
    await title.click();
    await box.fill("Thrown away");
    await box.press("Escape");
    await settle(page, 400);
    check("Escape leaves the name alone", (await title.innerText()).trim() === long);
    await title.click();
    await box.fill("   ");
    await box.press("Enter");
    await settle(page, 700);
    check("an empty name is not saved", (await listed(page)).some((p) => p.id === made?.id && p.name === long));
    await title.click();
    await box.fill("Walk test");
    await box.press("Enter");
    await settle(page, 1300);

    // Fill it from the search on the page.
    const search = page.getByLabel("Search for recitations to add");
    const rows = page.locator("section ul li button");
    const added: string[] = [];
    for (const q of ["kahf", "mulk", "yasin"]) {
      await search.fill(q);
      await settle(page, 1400);
      if (!(await rows.count())) continue;
      added.push((await rows.first().innerText()).split("\n")[0].trim());
      await rows.first().click();
      await settle(page, 1400);
    }
    check("recitations can be added from the search on the page", added.length === 3, `added ${added.length} of 3 (is the local library empty?)`);
    check("the page with its search open is no wider than the phone", (await sideways(page)) <= 1, `${await sideways(page)}px too wide`);
    await search.fill("kahf");
    await settle(page, 1400);
    check("one already in the playlist can't be added twice", await rows.first().isDisabled());
    await page.getByRole("button", { name: "Done" }).click();
    await settle(page, 500);
    check("the count follows", (await page.locator("header p").innerText()).trim() === `${added.length} recitations`);
    const tiny = await small(page);
    check("every control on the playlist page is a full-size target", tiny.length === 0, tiny.join(", "));

    // Reorder: the first to second, through the buttons VoiceOver uses.
    const order = () => page.locator("main ul > li").evaluateAll((els) => els.map((e) => (e as HTMLElement).innerText.split("\n")[0].trim()));
    const start = await order();
    await page.getByRole("button", { name: "Reorder playlist" }).click();
    await settle(page, 600);
    await page.getByRole("button", { name: /^Move .* down$/ }).first().dispatchEvent("click");
    await settle(page, 1000);
    await page.keyboard.press("Escape");
    await settle(page, 1600);
    await page.reload();
    await settle(page, 1500);
    const after = await order();
    check("a reorder is kept across a reload", after[0] === start[1] && after[1] === start[0], `${JSON.stringify(start)} -> ${JSON.stringify(after)}`);

    // Favorites, from the row's menu, and back out again.
    await page.locator('main button[aria-label^="More"]').first().click();
    await settle(page, 600);
    await page.getByRole("button", { name: /Add to favorites/i }).click();
    await settle(page, 1500);
    hearted.push("first row");
    await page.getByRole("button", { name: "Back" }).click();
    await settle(page, 1800);
    const banner = () => page.locator('a[aria-label="Favorites"]').locator("xpath=..").innerText();
    const favBefore = (await banner()).replace(/\s+/g, " ");
    check("hearting one shows on Library's Favorites", /\d+ recitation/.test(favBefore), favBefore);
    await page.getByRole("link", { name: "Favorites" }).click();
    await settle(page);
    check("Favorites lists it", (await page.locator('main button[aria-label^="More"]').count()) >= 1);
    const tinyFav = await small(page);
    check("every control on Favorites is a full-size target", tinyFav.length === 0, tinyFav.join(", "));
    await page.locator('main button[aria-label^="More"]').first().click();
    await settle(page, 600);
    await page.getByRole("button", { name: /Remove from favorites/i }).click();
    await settle(page, 1800);
    hearted.pop();
    await page.getByRole("button", { name: "Back" }).click();
    await settle(page, 1800);
    check("Back from Favorites goes to Library", path(page) === "/library", `went to ${path(page)}`);

    // Remove one, then delete the playlist: Cancel keeps it, Delete doesn't.
    await page.locator(`a[href="/library/${made?.id}"]`).click();
    await settle(page);
    await page.locator('main button[aria-label^="More"]').first().click();
    await settle(page, 600);
    await page.getByRole("button", { name: /Remove from this playlist/ }).click();
    await settle(page, 1800);
    check("removing one drops the count", (await page.locator("header p").innerText()).trim() === `${added.length - 1} recitations`);
    await page.getByRole("button", { name: /^Delete playlist/ }).click();
    await settle(page, 600);
    await page.getByRole("button", { name: "Cancel" }).click();
    await settle(page, 600);
    check("Cancel on delete keeps the playlist", (await listed(page)).some((p) => p.id === made?.id));
    await page.getByRole("button", { name: /^Delete playlist/ }).click();
    await settle(page, 600);
    // The confirming row, in the sheet; the trash on the page is "Delete playlist <name>".
    await page.locator('[role="dialog"]').getByRole("button", { name: /^Delete playlist/ }).click();
    await settle(page, 2200);
    check("Delete removes it and lands on Library", !(await listed(page)).some((p) => p.id === made?.id) && path(page) === "/library", `at ${path(page)}`);
    check("and its tile is gone", (await page.locator(`a[href="/library/${made?.id}"]`).count()) === 0);

    console.log("\n=== from a recitation's menu ===");
    // Home's Recently added has rows with a ⋮ for any account.
    // By address, not by the tab: in development Next's own badge sits on
    // the bottom-left corner, over the Home tab, and takes the tap.
    await page.goto(`${BASE}/`);
    await settle(page, 1500);
    await page.locator('main button[aria-label^="More"]').first().click();
    await settle(page, 600);
    await page.getByRole("button", { name: "Add to playlist" }).click();
    await settle(page, 1200);
    const made0 = (await mine()).length;
    await page.getByRole("button", { name: "New playlist" }).click();
    await settle(page, 500);
    check("New playlist in that sheet asks for a name too", (await box.count()) === 1 && (await mine()).length === made0);
    await box.fill("From a menu");
    await page.getByRole("button", { name: "Create" }).click();
    await settle(page, 2200);
    const fromMenu = (await mine()).find((p) => p.name === "From a menu");
    check("and makes it with the recitation in it", fromMenu?.trackCount === 1, JSON.stringify(fromMenu ?? null));

    console.log("\n=== Library itself ===");
    await page.getByRole("link", { name: "Library" }).last().click();
    await settle(page, 1500);
    const tinyLib = await small(page);
    check("every control on Library is a full-size target", tinyLib.length === 0, tinyLib.join(", "));
    check("Library is no wider than the phone", (await sideways(page)) <= 1);
    // Only reciters you follow (the owner, Dec 6 2026): no suggested faces
    // with Follow on them, and a way to the full list.
    check("Library offers no reciters to follow", (await page.getByRole("button", { name: /^Follow / }).count()) === 0);
    check(
      "Reciters leads to the full list",
      (await page.locator('main a[href="/reciters"]').count()) >= 1,
    );
    await page.getByRole("link", { name: "Favorites" }).click();
    await settle(page);
    const empty = (await page.locator("main").innerText()).replace(/\s+/g, " ");
    check("empty Favorites doesn't point at a heart the rows don't have", !/Tap the heart/i.test(empty) || !/0 recitations/.test(empty), empty.slice(0, 120));
  } finally {
    // Whatever happened, take back everything this run made.
    try {
      const now = await listed(page);
      for (const p of now.filter((x) => !before.some((b) => b.id === x.id))) {
        await page.evaluate((id) => fetch(`/api/playlists/${id}`, { method: "DELETE" }), p.id);
      }
      const left = (await listed(page)).length;
      check("cleanup: no playlist of this run's is left", left === before.length, `${left} playlists, ${before.length} before`);
      if (hearted.length) console.error("note: a favourite made by this run was left on; remove it by hand");
    } catch (err) {
      console.error("cleanup failed:", err);
      failures++;
    }
    await browser.close();
  }

  console.log(failures ? `\n${failures} FAILED` : "\nall Library checks passed");
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
