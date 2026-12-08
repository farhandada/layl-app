import "server-only";
import { prisma } from "@/lib/prisma";
import { getTracksByIds } from "@/lib/queries";
import { findTrackFromSource } from "@/lib/source-lookup";
import { pushLinksAdded } from "@/lib/push";
import { declineLabel, linkLabel, LINKS_PER_DAY, readLink, type DeclineReason, DECLINE_REASONS } from "@/lib/link-read";
import type { PlayerTrack } from "@/lib/types";

/**
 * Links testers send from Add, and what became of each (Dec 8 2026).
 *
 * The owner's shape: a tester pastes a link, it comes to the owner, the
 * owner's Mac imports it through the Add page they already use, and the
 * tester is told when it is in. So this file runs nothing and downloads
 * nothing — a row is a note that someone asked. The link reaches yt-dlp only
 * when the owner opens it (/admin?url=), which is the owner's own import,
 * gate and review, untouched.
 *
 * **Added is read, never written.** A link is added while a *published*
 * recitation carries its address. A draft says nothing to the person who
 * asked (drafts are the owner's), a split import answers with its first
 * piece, and a recitation deleted or unpublished later simply stops saying
 * Added. Only two things are stored: that the owner declined, and that the
 * person was told.
 */

/**
 * `notifiedAt` for a link Layl already had when it was sent: there was never
 * anything to tell, and it must not count as the day's one notification.
 */
const NOTHING_TO_TELL = new Date(0);

export type LinkState = "sent" | "added" | "declined";

export type MyLink = {
  id: string;
  /** The address as a row shows it. */
  label: string;
  state: LinkState;
  /** The grey line for a link not added: "Sent today", "Not added · …". */
  line: string;
  track: PlayerTrack | null;
};

/** Published recitations by source address: the first piece of each. */
async function publishedBySource(urls: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(urls)];
  if (unique.length === 0) return new Map();
  const rows = await prisma.track.findMany({
    where: { sourceUrl: { in: unique }, publishedAt: { not: null } },
    select: { id: true, sourceUrl: true },
    orderBy: { sourceStartSeconds: "desc" },
  });
  // Descending, so the earliest piece is the one left standing.
  return new Map(rows.map((r) => [r.sourceUrl as string, r.id]));
}

function sentLine(at: Date, now: Date): string {
  const days = Math.floor((now.getTime() - at.getTime()) / 86_400_000);
  if (days < 1) return "Sent today";
  if (days < 2) return "Sent yesterday";
  return `Sent ${days} days ago`;
}

/** One account's links, newest first, each with where it stands now. */
export async function myLinks(accountId: string, now = new Date()): Promise<MyLink[]> {
  const rows = await prisma.linkRequest.findMany({
    where: { accountId },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  const added = await publishedBySource(rows.map((r) => r.sourceUrl));
  // Through the library's own reader, so a row plays exactly what the
  // library would hand this person, and a hidden recitation is not handed.
  const tracks = new Map((await getTracksByIds([...added.values()])).map((t) => [t.id, t]));
  return rows.map((r) => {
    const track = tracks.get(added.get(r.sourceUrl) ?? "") ?? null;
    // A recitation outranks a decline: the owner may add later what they
    // first turned down, and what is in the library is what is true.
    const state: LinkState = track ? "added" : r.status === "declined" ? "declined" : "sent";
    return {
      id: r.id,
      label: linkLabel(r.sourceUrl),
      state,
      line: state === "declined" ? declineLabel(r.reason) : sentLine(r.createdAt, now),
      track,
    };
  });
}

export type SendResult =
  | { ok: true; note: string | null }
  | { ok: false; status: number; error: string };

/**
 * A tester sends a link. Says only what the text itself decides; whether it
 * is recitation is the import's question, asked when the owner runs it.
 */
export async function sendLink(accountId: string, text: unknown, now = new Date()): Promise<SendResult> {
  const read = readLink(text);
  if (!read.ok) return { ok: false, status: 400, error: read.error };

  const mine = await prisma.linkRequest.findUnique({
    where: { accountId_sourceUrl: { accountId, sourceUrl: read.url } },
    select: { id: true },
  });
  if (mine) return { ok: true, note: "Already in your links" };

  // Already in the library, under this spelling or one stored before links
  // were made canonical: kept under the stored spelling so it reads Added.
  const existing = await findTrackFromSource(read.url);
  const stored = existing
    ? await prisma.track.findFirst({
        where: { id: existing.id, publishedAt: { not: null } },
        select: { sourceUrl: true },
      })
    : null;
  const sourceUrl = stored?.sourceUrl ?? read.url;
  if (stored && sourceUrl !== read.url) {
    const same = await prisma.linkRequest.findUnique({
      where: { accountId_sourceUrl: { accountId, sourceUrl } },
      select: { id: true },
    });
    if (same) return { ok: true, note: "Already in your links" };
  }

  // The day's allowance counts what still asks something of the owner; a
  // link Layl already had costs nobody anything.
  if (!stored) {
    const today = await prisma.linkRequest.count({
      where: {
        accountId,
        createdAt: { gt: new Date(now.getTime() - 86_400_000) },
        // Spelled with the null on its own: in SQL a NULL is neither equal
        // to a date nor unequal to it, so "not that date" alone dropped
        // every link still waiting and the sixth went through
        // (pnpm test:link-requests, the day it was written).
        OR: [{ notifiedAt: null }, { notifiedAt: { not: NOTHING_TO_TELL } }],
      },
    });
    if (today >= LINKS_PER_DAY) {
      return { ok: false, status: 429, error: `${LINKS_PER_DAY} links a day. Try again tomorrow.` };
    }
  }

  try {
    await prisma.linkRequest.create({
      // Already there: they are looking at it, and no notification follows.
      data: { accountId, sourceUrl, notifiedAt: stored ? NOTHING_TO_TELL : null },
    });
  } catch (err) {
    // Two taps of Send racing each other: the second finds the first's row.
    if ((err as { code?: string }).code === "P2002") return { ok: true, note: "Already in your links" };
    throw err;
  }
  return { ok: true, note: stored ? "Already in Layl" : null };
}

export type OpenRequest = {
  sourceUrl: string;
  label: string;
  /** Who asked, first to ask first. */
  names: string[];
  firstAskedMs: number;
  /** Where the owner's own import of it stands, when there is one. */
  progress: "draft" | "queued" | "failed" | null;
  /** The import's own words when it failed. */
  error: string | null;
};

/** What waits for the owner: links nobody has declined and no published recitation answers. */
export async function openRequests(): Promise<OpenRequest[]> {
  const rows = await prisma.linkRequest.findMany({
    where: { status: "sent" },
    orderBy: { createdAt: "asc" },
    select: { sourceUrl: true, createdAt: true, account: { select: { name: true } } },
  });
  const urls = [...new Set(rows.map((r) => r.sourceUrl))];
  if (urls.length === 0) return [];
  const [added, drafts, jobs] = await Promise.all([
    publishedBySource(urls),
    prisma.track.findMany({ where: { sourceUrl: { in: urls }, publishedAt: null }, select: { sourceUrl: true } }),
    prisma.importJob.findMany({ where: { sourceUrl: { in: urls } }, select: { sourceUrl: true, status: true, error: true } }),
  ]);
  const draft = new Set(drafts.map((d) => d.sourceUrl));
  const job = new Map(jobs.map((j) => [j.sourceUrl, j]));
  const byUrl = new Map<string, OpenRequest>();
  for (const r of rows) {
    if (added.has(r.sourceUrl)) continue;
    const j = job.get(r.sourceUrl);
    const open =
      byUrl.get(r.sourceUrl) ??
      byUrl
        .set(r.sourceUrl, {
          sourceUrl: r.sourceUrl,
          label: linkLabel(r.sourceUrl),
          names: [],
          firstAskedMs: r.createdAt.getTime(),
          progress: draft.has(r.sourceUrl)
            ? "draft"
            : j?.status === "failed"
              ? "failed"
              : j && j.status !== "done"
                ? "queued"
                : null,
          error: j?.status === "failed" ? j.error : null,
        })
        .get(r.sourceUrl)!;
    if (!open.names.includes(r.account.name)) open.names.push(r.account.name);
  }
  return [...byUrl.values()];
}

/** The owner turns a link down, for everyone who sent it. */
export async function declineLink(sourceUrl: string, reason: string | null): Promise<number> {
  const kept = reason && reason in DECLINE_REASONS ? (reason as DeclineReason) : null;
  const { count } = await prisma.linkRequest.updateMany({
    where: { sourceUrl, status: "sent" },
    data: { status: "declined", reason: kept },
  });
  return count;
}

/** The words of the notification: one recitation named, or how many. */
export function addedText(titles: string[]) {
  return titles.length === 1
    ? { title: "Your link is in Layl", body: titles[0] }
    : { title: `${titles.length} of your links are in Layl`, body: titles.slice(0, 3).join(" · ") };
}

/**
 * Tells everyone whose link has been published since they were last told.
 * Called where publishing happens with the server's keys to hand: the
 * owner's save of a draft (app/api/tracks/[id]) and the owner's Requests
 * list, which catches what the Mac's worker published by itself.
 *
 * Marked told before anything is sent, so a send that hangs can't repeat,
 * and marked whether or not a notification goes: the Add tab is what tells
 * a person without notifications. One notification a day per account — the
 * rest of that day's are in the list they will open from the first.
 */
export async function tellAdded(now = new Date()): Promise<number> {
  const waiting = await prisma.linkRequest.findMany({
    where: { notifiedAt: null },
    select: { id: true, accountId: true, sourceUrl: true },
  });
  if (waiting.length === 0) return 0;
  const added = await publishedBySource(waiting.map((w) => w.sourceUrl));
  const ready = waiting.filter((w) => added.has(w.sourceUrl));
  if (ready.length === 0) return 0;

  const marked = await prisma.linkRequest.updateMany({
    where: { id: { in: ready.map((r) => r.id) }, notifiedAt: null },
    data: { notifiedAt: now },
  });
  // Another call got here first (two saves at once): it does the telling.
  if (marked.count !== ready.length) return 0;

  const titles = new Map(
    (
      await prisma.track.findMany({
        where: { id: { in: [...new Set(added.values())] } },
        select: { id: true, title: true, reciter: { select: { name: true } } },
      })
    ).map((t) => [t.id, `${t.title} · ${t.reciter.name}`]),
  );
  const byAccount = new Map<string, string[]>();
  for (const r of ready) {
    const title = titles.get(added.get(r.sourceUrl)!);
    if (title) byAccount.set(r.accountId, [...(byAccount.get(r.accountId) ?? []), title]);
  }
  let sent = 0;
  for (const [accountId, mine] of byAccount) {
    const toldToday = await prisma.linkRequest.count({
      where: {
        accountId,
        // Before this call's own marks, and after NOTHING_TO_TELL.
        notifiedAt: { gt: new Date(now.getTime() - 20 * 3_600_000), lt: now },
      },
    });
    if (toldToday > 0) continue;
    try {
      sent += await pushLinksAdded(accountId, addedText(mine), now);
    } catch (err) {
      console.error(`link-requests: telling ${accountId} failed`, err);
    }
  }
  return sent;
}
