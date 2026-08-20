/**
 * Does a proxy get YouTube past the bot check from this machine?
 *
 * This is the one question the whole "imports without a laptop" plan rests on,
 * and it cannot be answered from a laptop. YouTube's refusal is a judgement
 * about the *address* the request comes from: a home connection is fine and a
 * datacenter is not, so running this on a dev machine proves only that the
 * plumbing works. To answer the real question, run it from the deployed
 * instance — the address that is actually being refused.
 *
 *   pnpm test:proxy                       # a default, known-good recitation
 *   pnpm test:proxy <youtube-url>         # a link that is failing for you
 *
 * It probes once with the proxy bypassed and once with it applied, and prints
 * both outcomes. What matters is the pair, not either line alone:
 *
 *   direct fails, proxy succeeds   the proxy is the fix — the plan holds
 *   both succeed                   this address isn't being refused; you are
 *                                  likely running it from home, so it proves
 *                                  the wiring and nothing about production
 *   both fail                      the proxy is not sufficient here. Check the
 *                                  reason: a credential or connection error is
 *                                  a setup problem, a second bot check means
 *                                  this proxy's addresses are burnt too
 *   direct succeeds, proxy fails   the proxy itself is broken, not YouTube
 *
 * Only a probe: metadata, no media. That keeps a run to a few hundred KB of
 * paid residential bandwidth rather than a whole recitation, and the bot check
 * is applied to the probe as readily as to the download.
 */
import "dotenv/config";
import { ExtractError, probe } from "@/lib/extract";

/**
 * "Me at the zoo" — the first video uploaded to YouTube, chosen for being the
 * one least likely to be deleted, age-gated or region-locked out from under
 * this test. It was a recitation link until that link died: a dead default
 * fails *both* halves for a reason that has nothing to do with addresses,
 * which reads exactly like "the proxy didn't help" and is the one wrong
 * answer this script must not give. Content is irrelevant here anyway — the
 * bot check judges the caller, not the video. Pass a real recitation URL as
 * an argument when that is what you want to exercise.
 */
const DEFAULT_URL = "https://www.youtube.com/watch?v=jNQXAC9IVRw";

type Outcome =
  | { ok: true; title: string; seconds: number }
  | { ok: false; message: string; botCheck: boolean; seconds: number };

async function attempt(url: string): Promise<Outcome> {
  const started = Date.now();
  const elapsed = () => (Date.now() - started) / 1000;
  try {
    const result = await probe(url);
    return { ok: true, title: result.title, seconds: elapsed() };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : String(err),
      botCheck: err instanceof ExtractError && err.botCheck === true,
      seconds: elapsed(),
    };
  }
}

/**
 * Runs `body` with YTDLP_PROXY unset, then restores it.
 *
 * Reaching into the environment rather than taking a flag because `proxyArgs`
 * reads it directly, and the point of this script is to exercise the same code
 * path the import route uses rather than a parallel one that could disagree
 * with it.
 */
async function withoutProxy<T>(body: () => Promise<T>): Promise<T> {
  const saved = process.env.YTDLP_PROXY;
  delete process.env.YTDLP_PROXY;
  try {
    return await body();
  } finally {
    if (saved !== undefined) process.env.YTDLP_PROXY = saved;
  }
}

function describe(label: string, outcome: Outcome): void {
  const took = `${outcome.seconds.toFixed(1)}s`;
  if (outcome.ok) {
    console.log(`  ${label}  OK    ${took}  "${outcome.title}"`);
  } else {
    console.log(
      `  ${label}  FAIL  ${took}  ${outcome.botCheck ? "[BOT CHECK] " : ""}${outcome.message}`,
    );
  }
}

async function main(): Promise<void> {
  const url = process.argv[2] ?? DEFAULT_URL;
  const proxy = process.env.YTDLP_PROXY?.trim();

  console.log(`\nyoutube proxy check\n  url    ${url}`);

  if (!proxy) {
    console.log(
      "\nYTDLP_PROXY is not set — there is nothing to compare against.\n" +
        "Set it and run again:\n\n" +
        "  YTDLP_PROXY=http://user:pass@host:port pnpm test:proxy\n",
    );
    process.exit(1);
  }

  // Host only. The rest is a password, and this prints to a terminal that may
  // well be shared in a screenshot.
  let host = "(unparseable)";
  try {
    host = new URL(proxy).host;
  } catch {
    /* Leave the placeholder; the attempt below will report it properly. */
  }
  console.log(`  proxy  ${host}\n`);

  const direct = await withoutProxy(() => attempt(url));
  describe("direct", direct);

  const proxied = await attempt(url);
  describe("proxy ", proxied);

  console.log("");

  if (!direct.ok && proxied.ok) {
    console.log("The proxy is the fix: this address is refused, the proxy is not.");
    return;
  }
  if (direct.ok && proxied.ok) {
    console.log(
      "Both worked — this address isn't being refused, so this run proves the\n" +
        "wiring only. Run it again from the deployed instance for the real answer.",
    );
    return;
  }
  if (direct.ok && !proxied.ok) {
    console.log("YouTube is fine from here; the proxy itself is the problem.");
    process.exit(1);
  }

  // Both failed. Narrowed explicitly rather than inferred from the branches
  // above: they eliminate the other three combinations between two separate
  // unions, which is a step TypeScript does not take.
  console.log(
    !proxied.ok && proxied.botCheck
      ? "Refused through the proxy too — these proxy addresses are burnt as well.\n" +
          "Try a different pool before concluding the approach doesn't work."
      : "Refused through the proxy, but not as a bot check — read the reason above;\n" +
          "a connection or credential error is a setup problem, not a verdict.",
  );
  process.exit(1);
}

main().catch((err) => {
  console.error("\ntest-proxy failed to run\n", err);
  process.exit(1);
});
