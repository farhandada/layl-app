/**
 * Does anything appear or vanish in one frame when a button is pressed?
 *
 *   pnpm test:motion                 (the dev server must be running on :3000)
 *   pnpm test:motion player          (just the full player and what it opens)
 *   MOTION_HEADED=1 pnpm test:motion (watch it)
 *
 * The owner, Nov 30 2026: the queue rose smoothly from the player's queue
 * button and then, on closing, "the animation isnt smooth like spotify and
 * not suited for an app" — it was unmounted outright, there one frame and
 * gone the next. Opening and closing had both been called "smooth" in
 * decisions.md the same day; only the opening was. Nobody can press every
 * button on the phone after every change, so this does it.
 *
 * How: a sampler in the page records, on every animation frame, how much of
 * each sheet, dialog, menu, dim layer and any large element added to the page
 * is on the screen (on-screen share of its box x the product of its and its
 * ancestors' opacity). Then every button on every screen — and every button
 * inside the full player — is pressed. Whatever opened is closed again the
 * way a thumb would: its close/cancel/done control, else a tap on the dark
 * behind it, else Escape. A **cut** is an element whose visibility changed by
 * more than CUT_STEP between two frames: shown to gone, or gone to shown,
 * with no frames in between. A 420ms slide on the sheets' curve moves at most
 * about a tenth per frame, so half is unmistakable.
 *
 * Buttons whose label sounds like it changes data (remove, delete, follow,
 * save, send…) are left alone; it is the owner account on the local DB.
 * A page that navigates is reported as navigation and not judged.
 */
import "dotenv/config";
import { newInviteCode } from "../lib/invite-code";
import { prisma } from "../lib/prisma";
import "dotenv/config";
import { watch } from "node:fs";
import { devices, type Browser, type Page } from "playwright";
import { launchWebKit } from "./webkit-ready";

const BASE = process.env.PHONE_BASE_URL ?? "http://localhost:3000";
const CUT_STEP = 0.5;
/**
 * A jump across a frame longer than this is the page stalling mid-motion
 * (rendering), not motion missing. Reported as "slow", not failed: this
 * Mac's headless WebKit is not the phone's, so stalls here are leads to
 * check in the Simulator, not verdicts.
 */
const STALL_MS = 40;
/** Long enough for the slowest motion here (480ms rise) and a render after. */
const SETTLE_MS = 900;
const MAX_BUTTONS_PER_SCREEN = 30;

const SKIP =
  /remove|delete|clear|sign ?out|log ?out|unfollow|follow|favou?rite|\blike|heart|download|submit|send|save|leave|reset|invite|report|upload|replace|share|copy|install|allow|notif|apply|discard|approve|reject|merge|import|refresh|retry|end chat|give feedback|request/i;

/** `gap`: ms since the frame before. Two frames' worth or less is a cut; more is a stall. */
type Cut = { label: string; step: number; at: number; dir: "in" | "out"; gap: number };
type Sample = { frames: number; ms: number; cuts: Cut[]; opened: string[]; reloaded?: boolean };

/**
 * Hot reloads seen so far. Other sessions edit files while this runs, and
 * Fast Refresh re-creates what is open: a streak sheet vanished and came
 * back mid-rise as player-provider.tsx was saved (Nov 30 2026), and nine
 * openings in a row with nothing saved were smooth. A press that saw one
 * is reported as "reload", not failed.
 */
let reloads = 0;

/** Installed before any page script. Plain JS: it runs in the page. */
const SAMPLER = `(() => {
  const SEL = '[role=dialog],[role=alertdialog],[role=menu],.sheet-rise,[data-sheet-dim],[data-edge]';
  const M = (window.__motion = { on: false, frames: [], tracked: new Set(), pending: [], seq: 0 });
  const id = (el) => el.__mid || (el.__mid = ++M.seq);
  const name = (el) =>
    (el.getAttribute('aria-label') ||
      (el.matches('[data-sheet-dim]') ? 'dim' : '') ||
      (typeof el.className === 'string' ? el.className.split(/\\s+/).slice(0, 4).join('.') : '') ||
      el.tagName).slice(0, 48);
  const vis = (el) => {
    if (!el.isConnected) return 0;
    const r = el.getBoundingClientRect();
    const area = r.width * r.height;
    if (area < 1) return 0;
    const ix = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0));
    const iy = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
    let op = 1;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden') return 0;
      op *= +cs.opacity;
    }
    return ((ix * iy) / area) * op;
  };
  const painted = (el) => {
    if (/^(IMG|CANVAS|VIDEO|svg|P|H1|H2|H3|UL|OL)$/.test(el.tagName)) return true;
    const cs = getComputedStyle(el);
    if (cs.backgroundImage !== 'none') return true;
    const m = cs.backgroundColor.match(/rgba?\(([^)]+)\)/);
    return !!m && (m[1].split(',')[3] === undefined || parseFloat(m[1].split(',')[3]) > 0.05);
  };
  new MutationObserver((recs) => {
    if (!M.on) return;
    for (const r of recs) for (const n of r.addedNodes) if (n.nodeType === 1) M.pending.push(n);
  }).observe(document, { childList: true, subtree: true });
  const tick = (t) => {
    if (M.on) {
      for (const el of document.querySelectorAll(SEL)) M.tracked.add(el);
      const queue = M.pending.splice(0).map((el) => [el, 0]);
      while (queue.length) {
        const [el, depth] = queue.shift();
        if (!el.isConnected || M.tracked.has(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.width * r.height < 0.08 * innerWidth * innerHeight) continue;
        // A wrapper that paints nothing (a sheet's full-screen positioner)
        // is not something seen: judge what it holds instead.
        if (!painted(el)) {
          if (depth < 4) for (const c of el.children) queue.push([c, depth + 1]);
          continue;
        }
        let inside = false;
        for (const t of M.tracked) if (t !== el && t.isConnected && t.contains(el)) inside = true;
        if (!inside) M.tracked.add(el);
      }
      const f = { t, v: {} };
      for (const el of M.tracked) f.v[id(el)] = [vis(el), name(el)];
      M.frames.push(f);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  M.start = () => {
    M.frames = [];
    M.pending = [];
    M.tracked = new Set(document.querySelectorAll(SEL));
    M.on = true;
  };
  M.stop = () => {
    M.on = false;
    return M.frames;
  };
})();`;

type Frame = { t: number; v: Record<string, [number, string]> };

function analyse(frames: Frame[]): Sample {
  const ids = new Set<string>();
  for (const f of frames) for (const k of Object.keys(f.v)) ids.add(k);
  const cuts: Cut[] = [];
  const opened: string[] = [];
  for (const k of ids) {
    let prev: number | null = null;
    let prevT = frames[0]?.t ?? 0;
    let label = "";
    let worst: Cut | null = null;
    let first: number | null = null;
    let last = 0;
    for (const f of frames) {
      const s = f.v[k];
      // Not yet seen: it wasn't there, so it was invisible. Seen and gone
      // from the record can't happen (tracked is only added to).
      const v = s ? s[0] : 0;
      if (s) label = s[1];
      if (first === null && s) first = v;
      if (prev !== null) {
        const step = v - prev;
        if (Math.abs(step) > CUT_STEP && (!worst || Math.abs(step) > worst.step)) {
          worst = {
            label,
            step: Math.abs(step),
            at: Math.round(f.t - frames[0].t),
            dir: step > 0 ? "in" : "out",
            gap: Math.round(f.t - prevT),
          };
        }
      }
      prev = v;
      prevT = f.t;
      last = v;
    }
    if (worst) cuts.push({ ...worst, label });
    if ((first ?? 0) < 0.5 && last > 0.5) opened.push(label);
  }
  return {
    frames: frames.length,
    ms: frames.length ? Math.round(frames[frames.length - 1].t - frames[0].t) : 0,
    cuts,
    opened,
  };
}

async function sample(page: Page, act: () => Promise<unknown>): Promise<Sample> {
  const before = reloads;
  await page.evaluate(() => (window as unknown as { __motion: { start(): void } }).__motion.start());
  await act();
  await page.waitForTimeout(SETTLE_MS);
  const frames = (await page.evaluate(() =>
    (window as unknown as { __motion: { stop(): unknown } }).__motion.stop(),
  )) as Frame[];
  return { ...analyse(frames), reloaded: reloads !== before };
}

/** What is open on top of the page right now: the topmost overlay's selector key, or null. */
async function overlayCount(page: Page, scope: string | null) {
  return page.evaluate((scope) => {
    const all = [...document.querySelectorAll<HTMLElement>('[role=dialog],[role=alertdialog],[role=menu],.sheet-rise')];
    return all.filter((el) => {
      if (scope && el.matches(scope)) return false;
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== "hidden";
    }).length;
  }, scope);
}

/** Tags the buttons a thumb could press on this screen and returns their labels. */
async function tagButtons(page: Page, scope: string | null): Promise<string[]> {
  return page.evaluate(
    ([scope, max]) => {
      document.querySelectorAll("[data-motion-idx]").forEach((el) => el.removeAttribute("data-motion-idx"));
      const root: ParentNode = scope ? (document.querySelector(scope) ?? document) : document;
      const out: string[] = [];
      const seen = new Set<string>();
      for (const el of root.querySelectorAll<HTMLElement>('button, [role="button"]')) {
        if (el.closest(".sr-only") || (el as HTMLButtonElement).disabled) continue;
        if (!scope && el.closest('[role=dialog],[role=alertdialog],.sheet-rise')) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 8 || r.height < 8 || r.bottom < 0 || r.top > innerHeight) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === "hidden" || cs.pointerEvents === "none") continue;
        const label = (el.getAttribute("aria-label") || el.innerText || "").trim().replace(/\s+/g, " ").slice(0, 40);
        // Rows repeat ("Play …", "More options"): the first of each kind.
        const kind = label.replace(/^(Play|More options for|Options for|Pause) .*/, "$1 …").replace(/\d+/g, "#");
        if (!label || seen.has(kind)) continue;
        seen.add(kind);
        el.setAttribute("data-motion-idx", String(out.length));
        out.push(label);
        if (out.length >= (max as number)) break;
      }
      return out;
    },
    [scope, MAX_BUTTONS_PER_SCREEN] as const,
  );
}

/** Closes whatever is on top, the way a thumb would. Returns how. */
async function closeTop(page: Page, scope: string | null): Promise<string> {
  const how = await page.evaluate((scope) => {
    const all = [...document.querySelectorAll<HTMLElement>('[role=dialog],[role=alertdialog],[role=menu],.sheet-rise')].filter(
      (el) => !(scope && el.matches(scope)) && el.getBoundingClientRect().height > 1,
    );
    const top = all[all.length - 1];
    if (!top) return "none";
    const buttons = [...top.querySelectorAll<HTMLElement>("button")];
    const close =
      buttons.find((b) => /^(close|back|hide)/i.test(b.getAttribute("aria-label") ?? "")) ??
      buttons.find((b) => /^(cancel|done|close|not now|keep)$/i.test(b.innerText.trim()));
    if (close) {
      close.setAttribute("data-motion-close", "");
      return `"${(close.getAttribute("aria-label") || close.innerText).trim()}"`;
    }
    const backdrop = top.closest('[role="presentation"]') ?? top.parentElement?.closest('[role="presentation"]');
    if (backdrop) return "backdrop";
    return "escape";
  }, scope);
  if (how === "none") return how;
  if (how === "backdrop") await page.mouse.click(20, 40);
  else if (how === "escape") await page.keyboard.press("Escape");
  else await page.locator("[data-motion-close]").first().click({ timeout: 3000 });
  await page.evaluate(() => document.querySelectorAll("[data-motion-close]").forEach((e) => e.removeAttribute("data-motion-close")));
  return how;
}

type Result = { screen: string; button: string; phase: "open" | "close"; how?: string; s: Sample };
const results: Result[] = [];
const notes: string[] = [];

async function sweep(page: Page, screen: string, reset: () => Promise<void>, scope: string | null) {
  await reset();
  const labels = await tagButtons(page, scope);
  console.log(`\n${screen}: ${labels.length} buttons`);
  let dirty = false;
  for (let i = 0; i < labels.length; i++) {
    const label = labels[i];
    if (SKIP.test(label)) {
      if (process.env.MOTION_VERBOSE) console.log(`  ${label}: skipped (changes data)`);
      continue;
    }
    if (dirty) {
      await reset();
      const again = await tagButtons(page, scope);
      if (again[i] !== label) {
        notes.push(`${screen}: "${label}" moved after a reset; skipped`);
        continue;
      }
      dirty = false;
    }
    const url = page.url();
    const before = await overlayCount(page, scope);
    let open: Sample;
    try {
      open = await sample(page, () => page.locator(`[data-motion-idx="${i}"]`).click({ timeout: 3000 }));
    } catch (e) {
      notes.push(`${screen}: "${label}" couldn't be pressed (${String(e).split("\n")[0].slice(0, 160)})`);
      dirty = true;
      continue;
    }
    if (page.url() !== url || (scope && !(await page.locator(scope).count()))) {
      if (process.env.MOTION_VERBOSE) console.log(`  ${label}: ${page.url() !== url ? "navigated" : "closed the screen"}`);
      dirty = true;
      continue;
    }
    const after = await overlayCount(page, scope);
    if (process.env.MOTION_VERBOSE) console.log(`  ${label}: overlays ${before} → ${after}, cuts ${open.cuts.length}, opened ${open.opened.join("|")}`);
    if (after <= before) {
      if (open.cuts.length) results.push({ screen, button: label, phase: "open", s: open });
      // Toggles and in-place changes can leave state behind; start clean.
      dirty = open.cuts.length > 0 || open.opened.length > 0;
      continue;
    }
    results.push({ screen, button: label, phase: "open", s: open });
    let how = "";
    const close = await sample(page, async () => {
      how = await closeTop(page, scope);
    });
    results.push({ screen, button: label, phase: "close", how, s: close });
    const left = await overlayCount(page, scope);
    if (left > before) {
      notes.push(`${screen}: "${label}" opened something that ${how} didn't close`);
      dirty = true;
    }
    if (page.url() !== url) dirty = true;
  }
}

async function playAndOpenPlayer(page: Page) {
  await page.goto(`${BASE}/surah/112`);
  await page.locator('button[aria-label^="Play "]').first().click();
  await page.waitForFunction(
    () => {
      const a = document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])");
      return a && !a.paused && a.currentTime > 0.1;
    },
    null,
    { timeout: 30_000 },
  );
  await page.evaluate(() => {
    document.querySelector<HTMLAudioElement>("audio:not([data-clip-audio])")!.muted = true;
  });
}

async function main() {
  const only = process.argv[2];
  const browser: Browser = await launchWebKit({ headless: !process.env.MOTION_HEADED });
  // The Home Screen app's height, not Safari's: with Safari's bars the
  // player's Sleep and Queue were below the fold and never pressed.
  const context = await browser.newContext({
    ...devices["iPhone 15"],
    viewport: { width: 393, height: 852 },
    reducedMotion: "no-preference",
  });
  await context.addInitScript("window.__name = (f) => f");
  await context.addInitScript(SAMPLER);
  const page = await context.newPage();
  // Next 16 logs nothing in the page on a hot reload, so the source is
  // watched instead: a save anywhere the app is built from counts.
  for (const dir of ["app", "components", "lib"]) {
    watch(dir, { recursive: true }, () => {
      reloads++;
    }).unref();
  }
  const res = await page.request.get(`${BASE}/api/dev/as?role=owner`, { maxRedirects: 0 });
  if (res.status() >= 400) throw new Error(`Couldn't sign in through /api/dev/as (${res.status()})`);

  if (!only || only === "player") {
    // The full player itself, from the mini player.
    await playAndOpenPlayer(page);
    const open = await sample(page, () => page.locator('button[aria-label="Open now playing"]').click());
    results.push({ screen: "mini player", button: "Open now playing", phase: "open", s: open });
    const close = await sample(page, () => page.locator('button[aria-label^="Close"]').first().click());
    results.push({ screen: "mini player", button: "Open now playing", phase: "close", how: "chevron", s: close });

    const PLAYER = ".sheet-rise:has(button[aria-label='Queue'])";
    await sweep(
      page,
      "full player",
      async () => {
        if (!(await page.locator(PLAYER).count())) {
          if (!(await page.locator('button[aria-label="Open now playing"]').count())) await playAndOpenPlayer(page);
          await page.locator('button[aria-label="Open now playing"]').click();
          await page.waitForTimeout(SETTLE_MS);
        }
      },
      PLAYER,
    );
    await page.goto(`${BASE}/`);
  }

  if (!only || only === "follow") {
    // Repeat, in Follow along: a sheet with no dim, its box and its dots.
    await page.goto(`${BASE}/surah/26`);
    await page.locator('main button[aria-label^="Play Abdullah"]').last().click();
    await page.locator('button[aria-label="Open now playing"]').click();
    await page.getByText("Follow along", { exact: true }).click();
    await page.locator("[data-ayah]").first().waitFor();
    await page.waitForTimeout(SETTLE_MS);
    await page.evaluate(() => document.querySelector("audio")!.pause());
    const repeat = page.locator('footer button[aria-label^="Repeat"]');
    const up = await sample(page, () => repeat.click());
    results.push({ screen: "follow along", button: "Repeat", phase: "open", s: up });
    const down = await sample(page, () => page.locator('[data-clear-sheet] button[aria-label="Close"]').click());
    results.push({ screen: "follow along", button: "Repeat", phase: "close", how: "handle", s: down });
    await repeat.click();
    await page.waitForTimeout(SETTLE_MS);
    const chosen = await sample(page, () => page.locator('button[aria-label="3 times"]').click());
    results.push({ screen: "follow along", button: "3 times", phase: "close", how: "chosen", s: chosen });
    await page.goto(`${BASE}/`);
  }

  if (!only || only === "circle") {
    // A circle's board, its three words and the Qur'an tab, on a throwaway
    // circle of the owner's: no route below opens one.
    await prisma.circle.deleteMany({ where: { name: "test-motion" } });
    const circle = await prisma.circle.create({ data: { name: "test-motion", code: newInviteCode(), createdById: "owner", members: { create: { accountId: "owner" } } } });
    await prisma.circleJuz.create({ data: { circleId: circle.id, juz: 1, accountId: "owner" } });
    try {
      const qurans = page.getByRole("button", { name: "Qur’an" });
      await page.goto(`${BASE}/circles/${circle.id}`);
      await page.waitForTimeout(3500);
      const to = await sample(page, () => qurans.click());
      results.push({ screen: "circle", button: "Qur'an", phase: "open", s: to });
      const back = await sample(page, () => page.getByRole("button", { name: "Today" }).click());
      results.push({ screen: "circle", button: "Today", phase: "close", how: "word", s: back });
      await qurans.click();
      await page.waitForTimeout(SETTLE_MS);
      // One of each kind: the other 28 are the same button.
      for (const [label, name] of [["Juz 1, yours", "yours"], ["Juz 2, open", "open"]]) {
        const up = await sample(page, () => page.getByRole("button", { name: label, exact: true }).click());
        results.push({ screen: "circle, Qur'an", button: name, phase: "open", s: up });
        const down = await sample(page, () => page.keyboard.press("Escape"));
        results.push({ screen: "circle, Qur'an", button: name, phase: "close", how: "Escape", s: down });
      }
    } finally {
      await prisma.circle.deleteMany({ where: { name: "test-motion" } });
      await prisma.$disconnect();
    }
  }

  if (!only || only === "screens") {
    const reciter = await page.evaluate(async () => {
      const r = await fetch("/api/reciters").then((r) => (r.ok ? r.json() : null)).catch(() => null);
      const list = Array.isArray(r) ? r : (r?.reciters ?? []);
      return (list[0]?.slug ?? list[0]?.id ?? null) as string | null;
    });
    const routes = [
      "/",
      "/search",
      "/library",
      "/reciters",
      ...(reciter ? [`/reciter/${reciter}`] : []),
      "/surah/18",
      "/account",
      "/account/settings",
      // The owner's notes and the sheet each opens (components/feedback-list.tsx).
      "/account/feedback",
      "/discover",
    ];
    for (const route of routes) {
      await sweep(
        page,
        route,
        async () => {
          // A press can leave a navigation in flight that races this one.
          for (let tries = 0; ; tries++) {
            try {
              await page.goto(BASE + route);
              break;
            } catch (e) {
              if (tries >= 2) throw e;
              await page.waitForTimeout(1000);
            }
          }
          await page.waitForTimeout(1500);
        },
        null,
      );
    }
  }

  await browser.close();

  console.log("\n— Results —");
  let bad = 0;
  let slow = 0;
  for (const r of results) {
    const cut = r.s.reloaded ? [] : r.s.cuts.filter((c) => c.gap <= STALL_MS);
    const stall = r.s.cuts.filter((c) => c.gap > STALL_MS);
    const tag = r.s.reloaded && r.s.cuts.length ? "reload" : cut.length ? "CUT " : stall.length ? "slow" : "ok  ";
    if (cut.length) bad++;
    if (!cut.length && stall.length) slow++;
    const what = r.s.cuts.length
      ? r.s.cuts
          .map((c) =>
            c.gap <= STALL_MS
              ? `${c.label} ${c.dir === "in" ? "appeared" : "vanished"} in one frame (${c.step.toFixed(2)} at ${c.at}ms)`
              : `${c.label} jumped ${c.step.toFixed(2)} over a ${c.gap}ms frame at ${c.at}ms`,
          )
          .join("; ")
      : `${r.s.frames} frames over ${r.s.ms}ms`;
    console.log(`${tag} ${r.screen} › ${r.button} › ${r.phase}${r.how ? ` (${r.how})` : ""} — ${what}`);
  }
  for (const n of notes) console.log(`note  ${n}`);
  console.log(`\n${bad} cut${bad === 1 ? "" : "s"} and ${slow} stalled in ${results.length} openings and closings`);
  process.exit(bad ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
