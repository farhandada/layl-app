/**
 * Every screen, as a tester and as the owner, in WebKit at iPhone size: is
 * each control big enough for a thumb, and does the page stay as wide as the
 * phone?
 *
 *   pnpm test:targets            (the dev server must be running on :3000)
 *
 * The app holds itself to 48px targets (CLAUDE.md, "Mobile first") and until
 * Nov 2026 nothing checked it. A walk of every screen that month found the
 * rule broken in the places used most: the mini player's Pause (40px) and
 * Next (34), the full player's close (38), its reciter link (32) and its seek
 * line (4px tall — the field was the line), the ⋮ on every row (36), Search's
 * filter chips (36), the Add screen's tabs (36) and fields (38), and the grab
 * handle on every sheet (24). The bar here is 44px, Apple's own floor: a
 * 48px control with a hairline border measures a fraction under.
 *
 * Also here, because they were found on the same walk and are a tap away:
 * Log out asks first and shows a tester their code; the code is written with
 * its hyphen; Search has a way to empty its box.
 *
 * Not checked: <select>. Desktop WebKit draws its own control at 23px
 * whatever the CSS says; on iOS they take the height they are given, which
 * was looked at in the Simulator.
 */
import "dotenv/config";
import { type BrowserContext, type Page } from "playwright";
import { prisma } from "@/lib/prisma";
import { launchWebKit } from "./webkit-ready";

const BASE = process.env.PHONE_BASE ?? "http://localhost:3000";
const MIN = 44;
let failures = 0;
function check(label: string, ok: boolean, detail = "") {
  if (ok) console.log(`ok    ${label}`);
  else {
    failures++;
    console.error(`FAIL  ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

/** Controls under MIN either way inside `scope`, and how far the page overflows sideways. */
async function measure(page: Page, scope: string) {
  return page.evaluate(
    ([sel, min]) => {
      const out: string[] = [];
      const seen = document.querySelectorAll(
        `${sel} button, ${sel} a[href], ${sel} [role=radio], ${sel} [role=tab], ${sel} input:not([type=hidden]):not([type=file]):not([type=checkbox]):not([type=radio]), ${sel} textarea`,
      );
      for (const el of seen) {
        if (el.closest(".sr-only")) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === "hidden" || cs.display === "none") continue;
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        if (r.width >= (min as number) && r.height >= (min as number)) continue;
        const label = (el.getAttribute("aria-label") || (el as HTMLElement).innerText || (el as HTMLInputElement).placeholder || el.tagName)
          .trim()
          .replace(/\s+/g, " ")
          .slice(0, 26);
        out.push(`${label} ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
      return {
        small: [...new Set(out)],
        over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    },
    [scope, MIN] as const,
  );
}

async function screen(page: Page, who: string, label: string, scope = "body") {
  const m = await measure(page, scope);
  check(`${who}: ${label} has no control under ${MIN}px`, m.small.length === 0, m.small.slice(0, 6).join(", "));
  if (scope === "body") check(`${who}: ${label} is no wider than the phone`, m.over <= 1, `${m.over}px too wide`);
}

async function open(context: BrowserContext, role: "tester" | "owner") {
  // tsx wraps named functions in a helper the page doesn't have.
  await context.addInitScript("window.__name = (f) => f");
  const page = await context.newPage();
  await page.goto(`${BASE}/api/dev/as?role=${role}`);
  await page.waitForTimeout(1200);
  return page;
}

/**
 * A new tester's welcome (components/first-open.tsx): shown while the account
 * has no picture, so the dev tester's is cleared for the walk; Skip leaves
 * it on the default, which is drawn the same as none. The welcome, Get
 * started, what's here, the picture step (Skip saving that default so it
 * never shows again), the reciters step — and `screen` holds each to 44px.
 */
async function firstOpen(page: Page) {
  const post = (avatar: string | null) =>
    page.evaluate(
      (a) =>
        fetch("/api/account/avatar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ avatar: a }),
        }).then((r) => r.json() as Promise<{ avatar: string | null }>),
      avatar,
    );
  {
    await post(null);
    await page.goto(`${BASE}/`);
    await page.waitForTimeout(1500);
    const welcome = page.getByRole("dialog", { name: "Welcome" });
    check("tester: a first open shows the welcome", (await welcome.count()) === 1);
    await screen(page, "tester", "the welcome", '[role="dialog"]');
    await page.getByRole("button", { name: "Get started" }).click();
    await page.waitForTimeout(500);
    check("tester: Get started shows what's here", (await page.getByRole("dialog", { name: "What's here" }).count()) === 1);
    await screen(page, "tester", "what's here: the streak", '[role="dialog"]');
    // Four pages (three until Dec 9 2026), a title and one line each, since Nov 27 2026 (the tour on
    // one night sky). Pages off screen are inert, so a heading counts only
    // while its page is the one shown.
    check("tester: the streak comes first", (await page.getByRole("heading", { name: "5 minutes a day" }).count()) === 1);
    await page.getByRole("dialog", { name: "What's here" }).getByRole("button", { name: "Next", exact: true }).click();
    await page.waitForTimeout(700);
    check("tester: then Discover", (await page.getByRole("heading", { name: "Find your reciters" }).count()) === 1);
    check("tester: and the streak's page is put away", (await page.getByRole("heading", { name: "5 minutes a day" }).count()) === 0);
    await screen(page, "tester", "what's here: discover", '[role="dialog"]');
    await page.getByRole("dialog", { name: "What's here" }).getByRole("button", { name: "Next", exact: true }).click();
    await page.waitForTimeout(700);
    // Word by word, its own page after Discover (the owner, Dec 9 2026:
    // "word for word and discover to be different aspects").
    check("tester: then word by word", (await page.getByRole("heading", { name: "Word by word" }).count()) === 1);
    await screen(page, "tester", "what's here: word by word", '[role="dialog"]');
    await page.getByRole("dialog", { name: "What's here" }).getByRole("button", { name: "Next", exact: true }).click();
    await page.waitForTimeout(700);
    // Circles came in and "Paste a link" went out, Nov 25 2026 (B of
    // mockups/tour): a circle is how Layl travels, adding isn't open yet.
    check("tester: then circles, last", (await page.getByRole("heading", { name: "Listen together" }).count()) === 1);
    check("tester: nothing about adding", (await page.getByText("Available soon").count()) === 0);
    await screen(page, "tester", "what's here: circles", '[role="dialog"]');
    // Back, which there was none of until Nov 23 2026.
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.waitForTimeout(700);
    check("tester: Back goes to the page before", (await page.getByRole("heading", { name: "Word by word" }).count()) === 1);
    await page.getByRole("dialog", { name: "What's here" }).getByRole("button", { name: "Next", exact: true }).click();
    await page.waitForTimeout(700);
    await page.getByRole("dialog", { name: "What's here" }).getByRole("button", { name: "Continue", exact: true }).click();
    await page.waitForTimeout(800);
    check("tester: Continue asks for an icon", (await page.getByRole("dialog", { name: "Pick your icon" }).count()) === 1);
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.waitForTimeout(800);
    check("tester: Back from the icon is the tour's last page", (await page.getByRole("heading", { name: "Listen together" }).count()) === 1);
    await page.getByRole("dialog", { name: "What's here" }).getByRole("button", { name: "Continue", exact: true }).click();
    await page.waitForTimeout(800);
    // Letters first, nothing picked and nothing in English (the owner, Nov
    // 27 2026); Done waits for a pick.
    const icon = page.getByRole("dialog", { name: "Pick your icon" });
    check("tester: the icon step opens with nothing picked", (await icon.getByRole("button", { pressed: true }).count()) === 0);
    check("tester: and Done waits for a pick", await icon.getByRole("button", { name: "Done", exact: true }).isDisabled());
    check("tester: thirty letters and six emblems", (await icon.locator("[data-quiet-press][aria-pressed]").count()) === 36);
    await icon.getByRole("button", { name: "م", exact: true }).click();
    await page.waitForTimeout(400);
    check("tester: a tap picks one", (await icon.getByRole("button", { pressed: true }).count()) === 1);
    check("tester: and Done is ready", await icon.getByRole("button", { name: "Done", exact: true }).isEnabled());
    await screen(page, "tester", "the picture step", '[role="dialog"]');
    await page.getByRole("button", { name: "Skip", exact: true }).click();
    await page.waitForTimeout(500);
    const pick = page.getByRole("dialog", { name: "Pick reciters" });
    check("tester: then reciters to follow", (await pick.count()) === 1);
    // The faces pop in from a third of their size, the last about 1.4s in
    // (L, Nov 23 2026): measured before that, they read as small targets.
    await page.waitForTimeout(1600);
    await screen(page, "tester", "the reciters step", '[role="dialog"]');
    // E (Nov 23 2026): a Follow on each row, and Continue always there.
    check("tester: each reciter has its own Follow", (await pick.getByRole("button", { name: /^Follow / }).count()) > 0);
    check("tester: Continue needs no pick", await pick.getByRole("button", { name: "Continue", exact: true }).isEnabled());
    await pick.getByRole("button", { name: "Continue", exact: true }).click();
    await page.waitForTimeout(800);
    check("tester: Continue leaves for Home", (await page.locator('[role="dialog"]').count()) === 0, (await page.locator('[role="dialog"]').evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")))).join());
    await page.goto(`${BASE}/`);
    await page.waitForTimeout(1300);
    check("tester: and it doesn't come back", (await page.getByRole("dialog", { name: "Welcome" }).count()) === 0);
  }
  // The last step, setting the phone up (Nov 25 2026). Development has no
  // service worker, so the walk above finds nothing to set up and skips it;
  // each version is reached here on purpose. `welcomed=1` starts at the tour.
  // `here`: already on the tour, so neither reset nor reload.
  const toSetup = async (on: Page, url: string, here = false) => {
    if (!here) {
      await post(null);
      await on.goto(url);
      await on.waitForTimeout(1500);
    }
    await on.getByRole("dialog", { name: "What's here" }).getByRole("button", { name: "Skip", exact: true }).click();
    await on.waitForTimeout(400);
    await on.getByRole("button", { name: "Skip", exact: true }).click();
    await on.waitForTimeout(1800);
    await on.getByRole("dialog", { name: "Pick reciters" }).getByRole("button", { name: "Continue", exact: true }).click();
    await on.waitForTimeout(600);
    return on.getByRole("dialog", { name: "Set up" });
  };
  {
    // Push ready, no reminder yet: `reminder-demo` stands in, development only.
    const setup = await toSetup(page, `${BASE}/?welcomed=1&reminder-demo=1`);
    check("tester: with push, the last step offers every kind, three on, and a time",
      (await setup.getByRole("heading", { name: "Notifications" }).count()) === 1 &&
        (await setup.getByRole("switch").count()) === 5 &&
        (await setup.getByRole("switch", { checked: true }).count()) === 3 &&
        (await setup.getByRole("radio", { checked: true }).count()) === 1 &&
        (await setup.getByLabel("Other time").count()) === 1);
    await setup.getByRole("switch", { name: "Streak reminder" }).click();
    await page.waitForTimeout(200);
    check("tester: reminder off folds its times away", (await setup.getByRole("radio").count()) === 0);
    await setup.getByRole("switch", { name: "Streak reminder" }).click();
    await page.waitForTimeout(200);
    await screen(page, "tester", "set up: reminder", '[role="dialog"]');
    await setup.getByRole("button", { name: "Not now", exact: true }).click();
    await page.waitForTimeout(800);
    check("tester: Not now leaves for Home", (await page.locator('[role="dialog"]').count()) === 0);
  }
  {
    // A Safari tab, in a page of its own: iOS gives a page there no
    // PushManager, and an init script would outlive this check on `page`.
    const safari = await page.context().newPage();
    await safari.addInitScript(() => {
      delete (window as { PushManager?: unknown }).PushManager;
    });
    const setup = await toSetup(safari, `${BASE}/?welcomed=1`);
    check("tester: in Safari, the last step adds Layl to the Home Screen",
      (await setup.getByRole("heading", { name: "Add Layl to your phone" }).count()) === 1);
    await screen(safari, "tester", "set up: Home Screen", '[role="dialog"]');
    await setup.getByRole("button", { name: "Done", exact: true }).click();
    await safari.waitForTimeout(800);
    check("tester: Done leaves for Home", (await safari.locator('[role="dialog"]').count()) === 0);
    await safari.close();
  }
  {
    // Safari 26+ on an iPhone (Dec 1 2026): Safari's own screens play
    // instead of the written steps, with the arrow at Safari's ≡ (components/install-walk.tsx). The dev tester
    // has no invite code, so no code box shows here.
    // Since Dec 9 2026 it comes first, before the tour (the owner: "add the
    // add to home screen much earlier ... at the beginning"): everything after
    // it is done once, in the Home Screen app. Later goes on in Safari and
    // asks again at the end; Done goes on and doesn't.
    const iphone = () => "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1";
    const ios = await page.context().newPage();
    await ios.addInitScript((ua) => {
      delete (window as { PushManager?: unknown }).PushManager;
      Object.defineProperty(navigator, "userAgent", { get: () => ua });
    }, iphone());
    await post(null);
    await ios.goto(`${BASE}/?welcomed=1`);
    await ios.waitForTimeout(1500);
    const first = ios.getByRole("dialog", { name: "Add to Home Screen" });
    const walk = [
      await first.getByRole("heading", { name: "Add Layl to your Home Screen" }).count(),
      await first.locator('img[src="/install/step-1.jpg"]').count(),
      await first.locator(".install-start-here").count(),
      await first.getByText("Tap Share").count(),
      await ios.getByRole("dialog", { name: "What's here" }).count(),
    ];
    check("tester: in iPhone Safari, Add to Home Screen comes first, as Safari's own screens", walk.join() === "1,1,1,0,0", `heading, Safari's screens, arrow, written steps, tour: ${walk.join()}`);
    await screen(ios, "tester", "Safari: Home Screen first", '[role="dialog"]');
    await first.getByRole("button", { name: "Later", exact: true }).click();
    await ios.waitForTimeout(800);
    check("tester: Later goes on to the tour", (await ios.getByRole("dialog", { name: "What's here" }).count()) === 1);
    const later = await toSetup(ios, `${BASE}/?welcomed=1`, true);
    check("tester: after Later, the Home Screen is asked again at the end",
      (await later.getByRole("heading", { name: "Add Layl to your Home Screen" }).count()) === 1);
    await later.getByRole("button", { name: "Done", exact: true }).click();
    await ios.waitForTimeout(800);
    check("tester: Safari 27, Done leaves for Home", (await ios.locator('[role="dialog"]').count()) === 0);
    // Done at the start: the tour, and no second ask at the end.
    await post(null);
    await ios.goto(`${BASE}/?welcomed=1`);
    await ios.waitForTimeout(1500);
    await ios.getByRole("dialog", { name: "Add to Home Screen" }).getByRole("button", { name: "Done", exact: true }).click();
    await ios.waitForTimeout(800);
    await toSetup(ios, `${BASE}/?welcomed=1`, true);
    check("tester: after Done, the end doesn't ask again", (await ios.getByRole("heading", { name: "Add Layl to your Home Screen" }).count()) === 0);
    await ios.close();
  }
  {
    // The Home Screen app, opened for the first time after the code: the
    // tour, never the Home Screen step again.
    const app = await page.context().newPage();
    await app.addInitScript((ua) => {
      Object.defineProperty(navigator, "userAgent", { get: () => ua });
      Object.defineProperty(navigator, "standalone", { get: () => true });
    }, "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1");
    await post(null);
    await app.goto(`${BASE}/`);
    await app.waitForTimeout(1500);
    check("tester: the Home Screen app opens on the tour",
      (await app.getByRole("dialog", { name: "What's here" }).count()) === 1 &&
        (await app.getByRole("dialog", { name: "Add to Home Screen" }).count()) === 0 &&
        (await app.getByRole("dialog", { name: "Welcome" }).count()) === 0);
    await app.close();
  }
  {
    // Android in Chrome (Nov 27 2026, the owner's parents): push works in a
    // tab, so only a user agent marks it, and it must get Chrome's ⋮ steps,
    // not Safari's Share, and no code (the installed app shares Chrome's
    // sign-in). Development has no service worker, so Chrome never offers
    // its one-tap install here and the written steps are what show.
    const android = await page.context().newPage();
    await android.addInitScript(() => {
      Object.defineProperty(navigator, "userAgent", {
        get: () => "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0 Mobile Safari/537.36",
      });
    });
    const setup = await toSetup(android, `${BASE}/?welcomed=1`);
    check("tester: on Android, the last step adds Layl from Chrome's menu",
      (await setup.getByRole("heading", { name: "Add Layl to your phone" }).count()) === 1 &&
        (await setup.getByText("The three dots at the top right of Chrome.").count()) === 1 &&
        (await setup.getByText("Tap Share").count()) === 0 &&
        (await setup.getByText(/asks for your code/).count()) === 0);
    await screen(android, "tester", "set up: Android", '[role="dialog"]');
    await setup.getByRole("button", { name: "Done", exact: true }).click();
    await android.waitForTimeout(800);
    check("tester: on Android, Done leaves for Home", (await android.locator('[role="dialog"]').count()) === 0);
    await android.close();
  }
  {
    // The owner, Nov 22 2026: a picture is kept on Save, not on every tap.
    const stored = () =>
      prisma.account.findFirst({ where: { name: "Dev tester", role: "listener" }, select: { avatar: true } });
    await post("emblem:lantern:sky");
    await page.goto(`${BASE}/account`);
    await page.waitForTimeout(1300);
    await page.getByRole("button", { name: "Change profile picture" }).click();
    await page.waitForTimeout(500);
    const sheet = page.getByRole("dialog", { name: "Profile picture" });
    await screen(page, "tester", "the picture sheet", '[role="dialog"]');
    check("tester: Save waits for a change", await sheet.getByRole("button", { name: "Save" }).isDisabled());
    await sheet.getByRole("button", { name: "Mosque" }).click();
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await page.waitForTimeout(600);
    const afterCancel = await stored();
    check("tester: Cancel keeps the picture as it was", afterCancel?.avatar === "emblem:lantern:sky", String(afterCancel?.avatar));
    await page.getByRole("button", { name: "Change profile picture" }).click();
    await page.waitForTimeout(500);
    await sheet.getByRole("button", { name: "Mosque" }).click();
    await sheet.getByRole("button", { name: "Save" }).click();
    await page.waitForTimeout(900);
    const afterSave = await stored();
    check("tester: Save keeps the new one", afterSave?.avatar === "emblem:mosque:sky", String(afterSave?.avatar));
  }
}

async function sweep(page: Page, who: "tester" | "owner") {
  const reciter = await page.evaluate(() =>
    fetch("/api/search?q=a")
      .then((r) => r.json())
      .then((d) => (d.tracks?.[0]?.reciterId as string | undefined) ?? null)
      .catch(() => null),
  );
  const routes = [
    "/",
    "/search",
    "/library",
    "/library/favorites",
    "/library/downloaded",
    "/reciters",
    ...(reciter ? [`/reciter/${reciter}`] : []),
    "/surah/18",
    "/account",
    "/account/history",
    "/account/settings",
    ...(who === "owner" ? ["/account/feedback", "/account/testers", "/account/timings", "/admin"] : ["/add"]),
    "/discover",
  ];
  for (const route of routes) {
    await page.goto(BASE + route);
    await page.waitForTimeout(1500);
    await screen(page, who, route);
  }

  // The Add screen's second tab holds most of its fields.
  if (who === "owner") {
    await page.goto(`${BASE}/admin`);
    await page.waitForTimeout(1200);
    await page.getByRole("button", { name: /Upload a file/ }).click();
    await page.waitForTimeout(700);
    await screen(page, who, "/admin, Upload a file");
  }

  // Add is the last tab for both. The owner's is the Add screen; a tester's
  // says it's coming and offers nothing to add with.
  await page.goto(`${BASE}/library`);
  await page.waitForTimeout(1200);
  const tabs = await page
    .locator("[data-bottom-stack] nav a")
    .evaluateAll((els) => els.map((a) => `${(a as HTMLElement).innerText.trim()} ${a.getAttribute("href")}`));
  const addTab = who === "owner" ? "Add /admin" : "Add /add";
  check(`${who}: Add is the fifth and last tab`, tabs.length === 5 && tabs[4] === addTab, tabs.join(", "));
  await page.locator("[data-bottom-stack] nav a").last().click();
  await page.waitForTimeout(1500);
  const landed = new URL(page.url()).pathname;
  const main = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  if (who === "owner") {
    check("owner: the Add tab opens the Add screen", landed === "/admin" && /Add a recitation/.test(main), landed);
    await page.goto(`${BASE}/add`);
    await page.waitForTimeout(1200);
    check("owner: /add goes on to the Add screen", new URL(page.url()).pathname === "/admin", page.url());
  } else {
    // It said "Available soon" until Dec 8 2026; now it is where a tester
    // sends a link or a file of their own (components/add-links.tsx). The
    // link's field, Send and "Upload a file"; nothing that picks a reciter
    // from the library or names a surah.
    check("tester: the Add tab is theirs to send a link from", landed === "/add" && /Add a recitation/.test(main) && /YouTube\s*Instagram\s*TikTok/.test(main), `${landed}: ${main.slice(0, 60)}`);
    const fields = await page.locator("main input:not([type=file]), main textarea, main select").count();
    check("tester: one field, the link", fields === 1 && (await page.getByLabel("Link", { exact: true }).count()) === 1, `${fields} fields`);
    check("tester: a file of their own can be chosen", (await page.locator('main input[type="file"]').count()) === 1 && (await page.getByRole("button", { name: "Upload a file" }).count()) === 1);
    check("tester: Send waits for a link", await page.getByRole("button", { name: "Send", exact: true }).isDisabled());
    await page.goto(`${BASE}/admin`);
    await page.waitForTimeout(1200);
    check("tester: /admin still goes Home", new URL(page.url()).pathname === "/", page.url());
  }

  // Search with results on it: the chips only exist then.
  await page.goto(`${BASE}/search`);
  await page.waitForTimeout(1200);
  const box = page.locator("main input:not([type=hidden])").first();
  await box.click();
  await box.fill("kahf");
  await page.waitForTimeout(1500);
  await screen(page, who, "/search with results");
  const clear = page.getByRole("button", { name: "Clear search" });
  check(`${who}: Search has a way to empty its box`, (await clear.count()) === 1);
  if (await clear.count()) {
    await clear.click();
    await page.waitForTimeout(400);
    check(`${who}: and it empties it`, (await box.inputValue()) === "");
  }

  // Feedback is a tester's, top right of Home, and opens on what it can be
  // about. The owner has none: theirs to read, under Settings → Testers.
  // Nothing is sent from here (pnpm test:accounts sends one).
  await page.goto(`${BASE}/`);
  await page.waitForTimeout(1500);
  const feedback = page.locator("main header").getByRole("button", { name: "Feedback" });
  const reciterAsk = page.locator("main header").getByRole("button", { name: "Request a reciter" });
  if (who === "owner") {
    check("owner: Home has no Feedback button", (await feedback.count()) === 0);
    check("owner: nor a Request a reciter one", (await reciterAsk.count()) === 0);
  } else {
    check("tester: Home has a Feedback button", (await feedback.count()) === 1);
    const at = await feedback.boundingBox();
    // The name, if drawn: the owner's only since the button said what it does.
    const nameEl = page.locator("main header p");
    const name =
      (await nameEl.count()) === 0
        ? null
        : await nameEl.first().evaluate((el) => {
            const range = document.createRange();
            range.selectNodeContents(el);
            const r = range.getBoundingClientRect();
            return { x: r.left, width: r.width };
          });
    // Measured against the page, not the 390 the phone is: desktop WebKit
    // takes a scrollbar's width out of it.
    const wide = await page.evaluate(() => document.documentElement.clientWidth);
    check("tester: it is at the top right", !!at && at.x + at.width > wide - 24 && at.y < 90, JSON.stringify(at));
    // Home 1 (Dec 14 2026): the name in the middle for everyone, Feedback
    // alone at the right; Request a reciter is in Search and Library.
    check("tester: Request a reciter is no longer on Home", (await reciterAsk.count()) === 0);
    check(
      "tester: the name is centred, clear of Feedback",
      !!name && !!at && Math.abs(name.x + name.width / 2 - wide / 2) < 6 && name.x + name.width < at.x - 8,
      `name ${JSON.stringify(name)}, Feedback from ${at?.x}, screen ${wide}`,
    );
    // The narrowest iPhone in use: nothing may run off the edge or wrap.
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(300);
    const narrow = await page.evaluate(() => {
      const h = document.querySelector("main header")!;
      const r = h.getBoundingClientRect();
      const kids = [...h.querySelectorAll("button, p")].map((e) => e.getBoundingClientRect());
      return { ok: kids.every((k) => k.right <= r.right + 0.5 && k.height <= 49), header: r.height };
    });
    check("tester: at 375pt the name and Feedback still fit on the one row", narrow.ok && narrow.header <= 49, JSON.stringify(narrow));
    await page.setViewportSize({ width: 390, height: 844 });
    // F (Nov 23 2026): a full-screen note, Cancel / title / Send along the
    // top, the three kinds as a switch under them.
    // Asked for where one is looked for: under a search that found nothing.
    await page.goto(`${BASE}/search`);
    await page.waitForTimeout(1200);
    await page.getByRole("searchbox").fill("zzzq");
    await page.waitForTimeout(1500);
    check("tester: a search with no match says so", (await page.getByText("No results for “zzzq”").count()) === 1);
    await page.getByRole("button", { name: "Request a reciter" }).click();
    await page.waitForTimeout(800);
    {
      const sheet = page.getByRole("dialog", { name: "Request a reciter" });
      check("tester: Request a reciter opens straight on the request", (await sheet.getByRole("textbox", { name: "Reciter" }).count()) === 1);
      check("tester: with the Reciter kind picked", (await sheet.getByRole("tab", { name: "Reciter", selected: true }).count()) === 1);
      check("tester: Send is off until a reciter is typed", await sheet.getByRole("button", { name: "Send", exact: true }).isDisabled());
      await sheet.getByRole("textbox", { name: "Reciter" }).fill("Islam Sobhi");
      await page.waitForTimeout(200);
      check("tester: and on once one is", await sheet.getByRole("button", { name: "Send", exact: true }).isEnabled());
      await screen(page, who, "the reciter request", '[role="dialog"]');
      const full = await sheet.evaluate((e) => {
        const r = e.getBoundingClientRect();
        return r.top <= 0.5 && r.bottom >= window.innerHeight - 0.5;
      });
      check("tester: it fills the screen, so no Home shows under it", full);
      await sheet.getByRole("button", { name: "Cancel", exact: true }).click();
      await page.waitForTimeout(700);
      check("tester: Cancel puts it away", (await page.locator('[role="dialog"]').count()) === 0);
    }
    await page.goto(`${BASE}/`);
    await page.waitForTimeout(1500);
    await feedback.click();
    await page.waitForTimeout(800);
    {
      const sheet = page.locator('[role="dialog"]');
      const tabs = await sheet.getByRole("tab").allInnerTexts();
      check("tester: Feedback offers the three kinds", ["Problem", "Idea", "Reciter"].every((k) => tabs.includes(k)), tabs.join(", "));
      check("tester: and opens on a suggestion, ready to write", (await sheet.locator("textarea").count()) === 1);
      await screen(page, who, "the Feedback note", '[role="dialog"]');
      await sheet.getByRole("tab", { name: "Problem" }).click();
      await page.waitForTimeout(300);
      check("tester: switching kind stays on the one screen", (await page.getByRole("dialog", { name: "Report a problem" }).count()) === 1);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(700);
      check("tester: Escape puts it away", (await page.locator('[role="dialog"]').count()) === 0);
    }
  }

  await page.goto(`${BASE}/account/privacy`);
  await page.waitForTimeout(1300);
  await screen(page, who, "/account/privacy");
  const del = page.getByRole("button", { name: "Delete my data" });
  check(`${who}: Delete my data is ${who === "owner" ? "not offered" : "offered"}`, (await del.count()) === (who === "owner" ? 0 : 1));

  // Something playing: the mini player, the full player, and a sheet over it.
  await page.goto(`${BASE}/surah/18`);
  await page.waitForTimeout(1500);
  await page.locator('main [aria-label^="Play"]').first().click();
  await page.waitForTimeout(2200);
  await screen(page, who, "the mini player", "[data-bottom-stack]");
  await page.locator('main button[aria-label^="More"]').first().click();
  await page.waitForTimeout(700);
  await screen(page, who, "a recitation's menu", '[role="dialog"]');
  await page.keyboard.press("Escape");
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: /Open now playing/ }).click();
  await page.waitForTimeout(1300);
  await screen(page, who, "the full player", ".sheet-rise");
  const covered = await page.evaluate(() =>
    [...document.querySelectorAll(".sheet-rise button, .sheet-rise a[href], .sheet-rise input")]
      .filter((e) => e.getBoundingClientRect().width > 1 && !e.closest(".sr-only"))
      .map((e) => {
        const r = e.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return hit === e || e.contains(hit) ? null : (e.getAttribute("aria-label") || (e as HTMLElement).innerText).trim().slice(0, 24);
      })
      .filter(Boolean),
  );
  check(`${who}: no control in the full player sits under another`, covered.length === 0, covered.join(", "));
  // The seek line takes a thumb that lands near it, not only on it.
  const seek = page.locator('.sheet-rise input[aria-label="Seek"]');
  const line = (await seek.boundingBox())!;
  await page.mouse.click(line.x + line.width * 0.5, line.y + line.height / 2 + 16);
  await page.waitForTimeout(900);
  const at = await page.evaluate(() => {
    const a = [...document.querySelectorAll("audio")].find((x) => x.currentSrc);
    return a && a.duration ? a.currentTime / a.duration : -1;
  });
  check(`${who}: a tap 16px off the seek line still seeks`, at > 0.4 && at < 0.6, `landed at ${Math.round(at * 100)}% for a tap at 50%`);
  await page.getByRole("button", { name: "Close now playing" }).click();
  await page.waitForTimeout(700);
  await page.locator("[data-bottom-stack]").getByRole("button", { name: "Pause" }).click().catch(() => {});
}

async function main() {
  const browser = await launchWebKit();
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: "dark" as const, hasTouch: true };
  try {
    for (const who of ["tester", "owner"] as const) {
      console.log(`\n=== ${who} ===`);
      const context = await browser.newContext(phone);
      const page = await open(context, who);
      if (who === "tester") await firstOpen(page);
      await sweep(page, who);

      // Log out asks first; Cancel leaves you signed in.
      await page.goto(`${BASE}/account/settings`);
      await page.waitForTimeout(1300);
      if (who === "tester") {
        const text = (await page.locator("main").innerText()).replace(/\s+/g, " ");
        const code = /Your code ([A-Z0-9-]+)/.exec(text)?.[1] ?? "";
        // The dev tester is made without a code; a real tester's is written XXXX-XXXX.
        check("tester: a code on Settings is written with its hyphen", code === "" || /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code), `shown as "${code}"`);
      }
      await page.getByRole("button", { name: "Log out", exact: true }).click();
      await page.waitForTimeout(700);
      const asking = page.locator('[role="dialog"]');
      check(`${who}: Log out asks before it does anything`, (await asking.count()) === 1 && /\/account\/settings$/.test(page.url()));
      await screen(page, who, "the Log out sheet", '[role="dialog"]');
      await asking.getByRole("button", { name: "Cancel" }).click();
      await page.waitForTimeout(600);
      await page.reload();
      await page.waitForTimeout(1200);
      check(`${who}: Cancel leaves you signed in`, /\/account\/settings$/.test(page.url()), `at ${page.url()}`);
      await context.close();
    }
  } finally {
    await browser.close();
  }
  console.log(failures ? `\n${failures} FAILED` : "\nall target checks passed");
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
