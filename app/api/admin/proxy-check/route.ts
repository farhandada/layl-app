import { ownerOnly } from "@/lib/owner-only";
import { NextResponse } from "next/server";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { jsRuntimeArgs } from "@/lib/extract";

/**
 * Answers one question, from the only address where it can be answered:
 * does a residential proxy get this deployment past YouTube's bot check?
 *
 * The refusal is a judgement about the *calling address*, so the same test run
 * from a laptop passes both halves and proves nothing — a residential IP is
 * already trusted. It has to run from the datacenter that is actually being
 * refused, which is this one. Same reasoning as `pnpm test:proxy`, as a route
 * because reaching a shell on the VM means an SSH session and the person who
 * needs the answer is holding a phone.
 *
 * Temporary. Delete once the answer is known — it exists to make a decision,
 * not to stay.
 *
 * Gated by the session cookie like everything else (see proxy.ts), and it
 * probes rather than downloads, so a run costs a few hundred KB rather than a
 * whole recitation.
 */

const execFileAsync = promisify(execFile);

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const YTDLP = process.env.YTDLP_PATH || "yt-dlp";
const PROBE_TIMEOUT_MS = 45_000;

/**
 * "Me at the zoo" — the first video uploaded to YouTube, and the one least
 * likely of any to be deleted, age-gated or region-locked out from under this
 * test. That matters more than it sounds: a dead default makes both halves
 * fail for a reason that has nothing to do with addresses, which reads exactly
 * like the answer we came for. Override with ?url= to try a real recitation.
 */
const DEFAULT_URL = "https://www.youtube.com/watch?v=jNQXAC9IVRw";

/**
 * Same shape as lib/extract.ts's redaction, and here for the same reason: the
 * proxy URL carries its password, yt-dlp echoes it back on a connection
 * failure, and this response is read on a screen.
 */
function redact(text: string): string {
  return text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, "$1<redacted>@");
}

function isBotCheck(text: string): boolean {
  return /confirm.*(you're|you are) not a bot|not a bot/i.test(text);
}

type Attempt = {
  ok: boolean;
  botCheck: boolean;
  /** Last meaningful stderr line, redacted. Empty on success. */
  detail: string;
  ms: number;
};

/**
 * The same client the real extractor identifies as.
 *
 * Mirrored from lib/extract.ts rather than skipped, because leaving it out
 * makes this test *harsher* than the app: the deployment pins
 * `YTDLP_PLAYER_CLIENT=web_embedded`, the only client measured to complete a
 * download from this address, so a
 * probe without it can be refused where the app would have succeeded — and
 * that reads as "we're blocked, buy a proxy" when we aren't. A diagnostic
 * that doesn't run what production runs is worse than none.
 */
function playerClientArgs(): string[] {
  const client = process.env.YTDLP_PLAYER_CLIENT?.trim();
  return client ? ["--extractor-args", `youtube:player_client=${client}`] : [];
}

async function probe(url: string, proxy: string | null): Promise<Attempt> {
  const started = Date.now();
  const args = [
    "-J",
    "--no-playlist",
    "--no-warnings",
    ...playerClientArgs(),
    ...jsRuntimeArgs(),
    ...(proxy ? ["--proxy", proxy] : []),
    // `?url=` is the owner's to type and is not run through validateSourceUrl
    // (this probes any address), so "--" keeps a value like
    // "--batch-file=/proc/self/environ" from being read as an option, with
    // its contents echoed back in `detail`.
    "--",
    url,
  ];

  try {
    await execFileAsync(YTDLP, args, {
      timeout: PROBE_TIMEOUT_MS,
      maxBuffer: 32 * 1024 * 1024,
    });
    return { ok: true, botCheck: false, detail: "", ms: Date.now() - started };
  } catch (err) {
    const e = err as { stderr?: string; message?: string; code?: string };
    const stderr = redact(String(e.stderr ?? e.message ?? ""));
    const lastLine = stderr.trim().split("\n").filter(Boolean).pop() ?? "failed";
    return {
      ok: false,
      botCheck: isBotCheck(stderr),
      detail: lastLine,
      ms: Date.now() - started,
    };
  }
}

export async function GET(req: Request) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const url = new URL(req.url).searchParams.get("url")?.trim() || DEFAULT_URL;
  const proxy = process.env.YTDLP_PROXY?.trim() || null;

  if (!proxy) {
    return NextResponse.json({
      verdict: "NOT CONFIGURED",
      meaning:
        "YTDLP_PROXY isn't set on this deployment. Add it to " +
        ".env.production on the VM and restart the stack " +
        "(deploy/deploy.sh), then reload this page.",
    });
  }

  // Sequential, not parallel: two simultaneous requests for the same video
  // from the same deployment is itself a bot-shaped pattern, and the point
  // here is to measure the normal case rather than provoke a worse one.
  const direct = await probe(url, null);
  const proxied = await probe(url, proxy);

  // The four outcomes worth telling apart, each with what to do about it.
  const verdict = !direct.ok && direct.botCheck && proxied.ok
    ? {
        verdict: "PROXY FIXES IT",
        meaning:
          "Blocked from this server's own address, and works through the " +
          "proxy. This is the result we wanted — the proxy is the fix, and " +
          "YouTube imports can run server-side.",
      }
    : direct.ok && proxied.ok
      ? {
          verdict: "NOT BLOCKED RIGHT NOW",
          meaning:
            "Both worked, so this deployment's address isn't currently being " +
            "challenged. The proxy is wired up correctly, but this run doesn't " +
            "prove it's needed. Worth re-running later — the block tends to " +
            "arrive as request volume climbs.",
        }
      : !proxied.ok && proxied.botCheck
        ? {
            verdict: "PROXY ALSO BLOCKED",
            meaning:
              "The proxy's addresses are challenged too — that pool is burnt. " +
              "Try a different provider before abandoning the approach.",
          }
        : !proxied.ok
          ? {
              verdict: "PROXY NOT WORKING",
              meaning:
                "The proxied attempt failed for a reason other than the bot " +
                "check — usually wrong credentials, or a SOCKS endpoint where " +
                "an HTTP one was expected. This is a setup problem, not a " +
                "verdict on the approach. See proxied.detail below.",
            }
          : {
              verdict: "INCONCLUSIVE",
              meaning:
                "The direct attempt failed for a reason other than the bot " +
                "check — see direct.detail. That's usually a bad URL or an " +
                "unavailable video rather than anything about addresses.",
            };

  return NextResponse.json({
    ...verdict,
    testedUrl: url,
    direct,
    proxied,
  });
}
