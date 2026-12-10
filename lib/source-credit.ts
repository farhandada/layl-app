/**
 * Who first posted a recording, kept for Credits (lib/credits.ts).
 *
 * Runs on this Mac only (the worker after an import, and
 * `pnpm sources:credits`), with yt-dlp straight from home: no proxy, which
 * the YouTube imports never use either. One row per source link
 * (SourceCredit), so a long video cut into several recitations is asked about
 * once.
 *
 * The account name is the uploader yt-dlp reports, the display name before
 * the handle ("Tajweed Institute", not "tajweedinstitute"), as the Add form's
 * probe already prefers. It is a credit and nothing more: no code path may
 * read it as a reciter's name (CLAUDE.md).
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mushafPage, platformOf } from "./credits";
import { prisma } from "./prisma";

const execFileAsync = promisify(execFile);
const YTDLP = process.env.YTDLP_PATH || "yt-dlp";
const FETCH_TIMEOUT_MS = 60_000;

export type FetchedCredit = {
  channel: string | null;
  postedAt: Date | null;
  pageUrl: string | null;
  reachable: boolean;
};

/** yt-dlp's 20190613 → a date; anything else → null. */
export function parseUploadDate(raw: string | undefined): Date | null {
  const m = raw?.trim().match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(d.getTime()) ? null : d;
}

const clean = (v: string | undefined) => {
  const s = v?.trim();
  return s && s !== "NA" ? s.slice(0, 120) : null;
};

/** Pages already checked this run, so a mushaf of 114 files asks once. */
const pageChecked = new Map<string, boolean>();

async function pageExists(url: string): Promise<boolean> {
  const known = pageChecked.get(url);
  if (known !== undefined) return known;
  const ok = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(20_000) })
    .then((r) => r.ok)
    .catch(() => false);
  pageChecked.set(url, ok);
  return ok;
}

/**
 * What the source says about itself. Throws on a failure that says nothing
 * about the source (network, a bot check), so nothing wrong is written and
 * the next run asks again; a source that is gone comes back unreachable.
 */
export async function fetchSourceCredit(sourceUrl: string): Promise<FetchedCredit> {
  if (platformOf(sourceUrl) === "web") {
    const page = mushafPage(sourceUrl);
    return { channel: null, postedAt: null, pageUrl: page && (await pageExists(page)) ? page : null, reachable: true };
  }
  try {
    const { stdout } = await execFileAsync(
      YTDLP,
      ["--skip-download", "--no-playlist", "--no-warnings", "--socket-timeout", "20", "--print", "%(uploader)s\t%(channel)s\t%(upload_date)s", sourceUrl],
      { timeout: FETCH_TIMEOUT_MS },
    );
    const [uploader, channel, date] = stdout.trim().split("\n").pop()!.split("\t");
    return { channel: clean(uploader) ?? clean(channel), postedAt: parseUploadDate(date), pageUrl: null, reachable: true };
  } catch (err) {
    const stderr = String((err as { stderr?: string }).stderr ?? "");
    if (/Video unavailable|Private video|has been removed|does not exist|account.+terminated|Post not found|status code 404/i.test(stderr)) {
      return { channel: null, postedAt: null, pageUrl: null, reachable: false };
    }
    throw new Error(stderr.split("\n").find((l) => l.startsWith("ERROR")) ?? (err as Error).message);
  }
}

/** Fetches and keeps one source's credit. */
export async function recordSourceCredit(sourceUrl: string): Promise<FetchedCredit> {
  const credit = await fetchSourceCredit(sourceUrl);
  await prisma.sourceCredit.upsert({
    where: { sourceUrl },
    create: { sourceUrl, ...credit, checkedAt: new Date() },
    update: { ...credit, checkedAt: new Date() },
  });
  return credit;
}
