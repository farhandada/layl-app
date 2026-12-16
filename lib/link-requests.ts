import "server-only";
import { resolveInstagramShare } from "@/lib/instagram-share";
import { prisma } from "@/lib/prisma";
import { getReciters, getTracksByIds } from "@/lib/queries";
import { queueImport } from "@/lib/import-queue";
import { QueuedImportBody } from "@/lib/import-pipeline";
import { cleanReciterName, sameReciter } from "@/lib/tester-reciter";
import { findTrackFromSource } from "@/lib/source-lookup";
import { pushLinksAdded } from "@/lib/push";
import { platformName } from "@/lib/credits";
import {
  declineLabel,
  linkLabel,
  sentAgo,
  LINKS_PER_DAY,
  readLink,
  type DeclineReason,
  DECLINE_REASONS,
  FILES_PER_DAY,
  fileSize,
  MAX_NOTE_LENGTH,
  TESTER_MAX_FILE_BYTES,
} from "@/lib/link-read";
import { reciterIsResolvable } from "@/lib/reciter-resolve";
import { newStagedKey, STAGED_KEY, stagedContentType, stagedExtension } from "@/lib/staged-upload";
import {
  accountForStagedObject,
  deleteObject,
  directUploadAvailable,
  driver,
  objectSize,
  presignPut,
  StorageQuotaExceededError,
} from "@/lib/storage";
import { readUploadOptions } from "@/lib/upload-options";
import { queueStagedUpload } from "@/lib/upload-queue";
import type { PlayerTrack } from "@/lib/types";
import { pickAddedNews, type AnsweredRequest, type RequestNewsReciter } from "@/lib/request-news";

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
 * anything to tell. A date, not null, so it is never picked up as waiting,
 * and one no real telling can have, so the day's five can leave it out.
 */
const NOTHING_TO_TELL = new Date(0);

/**
 * Where a sent recitation stands, as its row's line of steps says it (the
 * owner's pick, Dec 10 2026: option 1 of mockups/add/flow-board). Only what
 * Layl knows: its job waiting (line), a worker on it (checking), a draft or
 * a failed job, which wait for the owner (waiting), a published recitation
 * (added), or the owner's no (declined). A request from before testers chose
 * the reciter, still waiting for the owner's tap, is in line too.
 */
export type LinkState = "line" | "checking" | "waiting" | "added" | "declined";

/** Whether a row can still change, so the tab asks again on coming back. */
export function stillMoving(state: LinkState): boolean {
  return state === "line" || state === "checking" || state === "waiting";
}

export type MyLink = {
  id: string;
  /** The address as a row shows it. */
  label: string;
  /** A file sent from the phone rather than an address. */
  file: boolean;
  state: LinkState;
  /** The grey line for a link not added: "Sent today", "Not added · …". */
  line: string;
  /** Who is reciting, as the sender chose or the library now says. */
  reciter: string | null;
  /** Sent in the last three days: an added one still shows in the queue then. */
  recent: boolean;
  track: PlayerTrack | null;
};

type Asked = { id: string; sourceUrl: string; uploadKey: string | null; trackId: string | null };

/**
 * The published recitation that answers each request, by the request's id.
 * A link is answered by a recitation carrying its address (the first piece
 * of a split); a file by the recitation its job made (`trackId`).
 */
async function publishedFor(rows: Asked[]): Promise<Map<string, string>> {
  const urls = [...new Set(rows.filter((r) => !r.uploadKey).map((r) => r.sourceUrl))];
  const made = [...new Set(rows.flatMap((r) => (r.uploadKey && r.trackId ? [r.trackId] : [])))];
  const [bySource, byId] = await Promise.all([
    urls.length
      ? prisma.track.findMany({
          where: { sourceUrl: { in: urls }, publishedAt: { not: null } },
          select: { id: true, sourceUrl: true },
          orderBy: { sourceStartSeconds: "desc" },
        })
      : [],
    made.length
      ? prisma.track.findMany({ where: { id: { in: made }, publishedAt: { not: null } }, select: { id: true } })
      : [],
  ]);
  // Descending, so the earliest piece is the one left standing.
  const source = new Map(bySource.map((r) => [r.sourceUrl as string, r.id]));
  const ids = new Set(byId.map((r) => r.id));
  const out = new Map<string, string>();
  for (const r of rows) {
    const id = r.uploadKey ? (r.trackId && ids.has(r.trackId) ? r.trackId : undefined) : source.get(r.sourceUrl);
    if (id) out.set(r.id, id);
  }
  return out;
}

function sentLine(at: Date, now: Date): string {
  const days = Math.floor((now.getTime() - at.getTime()) / 86_400_000);
  if (days < 1) return "Sent today";
  if (days < 2) return "Sent yesterday";
  return `Sent ${days} days ago`;
}

/** How long an added recitation keeps its row in the queue before living only in Your contributions. */
const RECENT_MS = 3 * 86_400_000;

/** One account's links, newest first, each with where it stands now. */
export async function myLinks(accountId: string, now = new Date()): Promise<MyLink[]> {
  const rows = await prisma.linkRequest.findMany({
    where: { accountId },
    orderBy: { createdAt: "desc" },
    take: 50,
    include: { reciter: { select: { name: true } } },
  });
  const urls = [...new Set(rows.filter((r) => !r.uploadKey).map((r) => r.sourceUrl))];
  const keys = rows.flatMap((r) => (r.uploadKey ? [r.uploadKey] : []));
  const [added, jobs, drafts] = await Promise.all([
    publishedFor(rows),
    urls.length || keys.length
      ? prisma.importJob.findMany({
          where: { OR: [{ sourceUrl: { in: urls } }, { uploadKey: { in: keys } }] },
          select: { sourceUrl: true, uploadKey: true, status: true, trackId: true },
        })
      : [],
    urls.length
      ? prisma.track.findMany({ where: { sourceUrl: { in: urls }, publishedAt: null }, select: { sourceUrl: true } })
      : [],
  ]);
  const jobOf = new Map(jobs.map((j) => [j.uploadKey ?? j.sourceUrl, j]));
  const drafted = new Set(drafts.map((d) => d.sourceUrl));
  // Through the library's own reader, so a row plays exactly what the
  // library would hand this person, and a hidden recitation is not handed.
  const tracks = new Map((await getTracksByIds([...added.values()])).map((t) => [t.id, t]));
  return rows.map((r) => {
    const track = tracks.get(added.get(r.id) ?? "") ?? null;
    const job = jobOf.get(r.uploadKey ?? r.sourceUrl);
    // A recitation outranks a decline: the owner may add later what they
    // first turned down, and what is in the library is what is true.
    const state: LinkState = track
      ? "added"
      : r.status === "declined"
        ? "declined"
        : (r.uploadKey ? Boolean(r.trackId ?? job?.trackId) : drafted.has(r.sourceUrl)) || job?.status === "failed"
          ? "waiting"
          : job?.status === "claimed"
            ? "checking"
            : "line";
    return {
      id: r.id,
      label: r.uploadName ?? linkLabel(r.sourceUrl),
      file: r.uploadKey !== null,
      state,
      line: state === "declined" ? declineLabel(r.reason) : sentLine(r.createdAt, now),
      reciter: track?.reciterName ?? r.reciter?.name ?? r.reciterName ?? null,
      recent: now.getTime() - r.createdAt.getTime() < RECENT_MS,
      track,
    };
  });
}

export type TesterReciter = { reciterId: string; reciterName?: undefined } | { reciterId?: undefined; reciterName: string };

/**
 * The reciter a tester chose, as the server holds it: an existing reciter
 * with something in the library, or a new name (lib/tester-reciter.ts). A
 * typed name that spells one already here, or one of their other
 * spellings, is that reciter, never a second profile.
 */
export async function readTesterReciter(input: {
  reciterId?: unknown;
  reciterName?: unknown;
}): Promise<{ ok: true; reciter: TesterReciter } | { ok: false; status: number; error: string }> {
  if (typeof input.reciterId === "string" && input.reciterId) {
    const found = await prisma.reciter.findFirst({
      where: { id: input.reciterId, tracks: { some: { publishedAt: { not: null } } } },
      select: { id: true },
    });
    return found ? { ok: true, reciter: { reciterId: found.id } } : { ok: false, status: 400, error: "Pick a reciter" };
  }
  const clean = cleanReciterName(input.reciterName);
  if (!clean.ok) return { ok: false, status: 400, error: clean.error };
  const same = sameReciter(clean.name, await getReciters({ withRecitations: true }));
  return { ok: true, reciter: same ? { reciterId: same.id } : { reciterName: clean.name } };
}

/** Whether a request's body named a reciter at all: a phone on the build before didn't. */
export function namesReciter(body: { reciterId?: unknown; reciterName?: unknown }): boolean {
  return Boolean(body.reciterId || body.reciterName);
}

/**
 * What this person sent that is in the library now: Library's "Your
 * contributions" (Dec 9 2026, the owner's ask). Read off the same answer as
 * the Add tab's list, so the two never disagree; one recitation once, even
 * if two of their links became it.
 */
export async function myContributions(accountId: string): Promise<PlayerTrack[]> {
  const seen = new Set<string>();
  return (await myLinks(accountId)).flatMap((l) => {
    if (l.state !== "added" || !l.track || seen.has(l.track.id)) return [];
    seen.add(l.track.id);
    return [l.track];
  });
}

export type SendResult =
  | { ok: true; note: string | null }
  | { ok: false; status: number; error: string };

/**
 * A tester sends a link. Says only what the text itself decides; whether it
 * is recitation is the import's question.
 *
 * With a reciter (Dec 10 2026) the link is queued at once, under that
 * reciter, and the worker may publish it on its own (lib/tester-post.ts).
 * Without one, from a phone still on the build before, it waits for the
 * owner's tap as it always did.
 */
export async function sendLink(
  accountId: string,
  text: unknown,
  reciterInput: { reciterId?: unknown; reciterName?: unknown } = {},
  now = new Date(),
  resolveShare: (url: string) => Promise<string | null> = resolveInstagramShare,
): Promise<SendResult> {
  let read = readLink(text);
  if (!read.ok) return { ok: false, status: 400, error: read.error };
  // An Instagram /share/ address becomes the reel's own before anything is
  // looked up, or the same reel shared twice would be two rows and an import
  // keyed on an id that is no shortcode.
  if (read.share) {
    const reel = await resolveShare(read.url);
    const resolved = reel ? readLink(reel) : null;
    if (!resolved?.ok || resolved.share) {
      return { ok: false, status: 400, error: "Open the reel and copy its own link" };
    }
    read = resolved;
  }
  let reciter: TesterReciter | null = null;
  if (namesReciter(reciterInput)) {
    const chosen = await readTesterReciter(reciterInput);
    if (!chosen.ok) return chosen;
    reciter = chosen.reciter;
  }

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
        uploadKey: null,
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

  const queueNow = reciter !== null && !stored;
  let id: string;
  try {
    ({ id } = await prisma.linkRequest.create({
      // Already there: they are looking at it, and no notification follows.
      data: {
        accountId,
        sourceUrl,
        notifiedAt: stored ? NOTHING_TO_TELL : null,
        reciterId: reciter?.reciterId ?? null,
        reciterName: reciter?.reciterName ?? null,
        approvedAt: queueNow ? now : null,
      },
      select: { id: true },
    }));
  } catch (err) {
    // Two taps of Send racing each other: the second finds the first's row.
    if ((err as { code?: string }).code === "P2002") return { ok: true, note: "Already in your links" };
    throw err;
  }
  if (queueNow) {
    const queued = await queueImport(
      QueuedImportBody.parse({ url: sourceUrl, reciterId: reciter!.reciterId, reciterName: reciter!.reciterName }),
    );
    // 409 is a job or a draft already standing for this link (someone else
    // sent it, or the owner ran it): this row follows that one. Any other
    // refusal is about the link itself (too long, not a video), said now.
    if (!queued.ok && queued.status !== 409) {
      await prisma.linkRequest.delete({ where: { id } }).catch(() => {});
      return { ok: false, status: queued.status, error: queued.error };
    }
  }
  return { ok: true, note: stored ? "Already in Layl" : null };
}

export type OpenRequest = {
  sourceUrl: string;
  label: string;
  /** Who asked, first to ask first. */
  names: string[];
  firstAskedMs: number;
  /** How long ago that was, as the row says it ("2 h"), read when listed. */
  sent: string;
  /** The site a link is on, by name; null for a file. */
  site: string | null;
  /** Where the owner's own import of it stands, when there is one. */
  progress: "draft" | "queued" | "failed" | null;
  /** The import's own words when it failed. */
  error: string | null;
  /** A sent file: its request, its size as read, and who the sender says recites. */
  file: { id: string; size: string; note: string | null } | null;
  /** The reciter the sender chose, when they did; it was queued as they sent it. */
  reciter: string | null;
};

/** What waits for the owner: links nobody has declined and no published recitation answers. */
export async function openRequests(now = new Date()): Promise<OpenRequest[]> {
  const rows = await prisma.linkRequest.findMany({
    where: { status: "sent" },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      sourceUrl: true,
      createdAt: true,
      uploadKey: true,
      uploadName: true,
      uploadBytes: true,
      note: true,
      approvedAt: true,
      trackId: true,
      reciterName: true,
      reciter: { select: { name: true } },
      account: { select: { name: true } },
    },
  });
  if (rows.length === 0) return [];
  const urls = [...new Set(rows.filter((r) => !r.uploadKey).map((r) => r.sourceUrl))];
  const keys = rows.flatMap((r) => (r.uploadKey ? [r.uploadKey] : []));
  const [added, drafts, jobs, fileJobs] = await Promise.all([
    publishedFor(rows),
    prisma.track.findMany({ where: { sourceUrl: { in: urls }, publishedAt: null }, select: { sourceUrl: true } }),
    prisma.importJob.findMany({ where: { sourceUrl: { in: urls } }, select: { sourceUrl: true, status: true, error: true } }),
    prisma.importJob.findMany({ where: { uploadKey: { in: keys } }, select: { uploadKey: true, status: true, error: true } }),
  ]);
  const draft = new Set(drafts.map((d) => d.sourceUrl));
  const job = new Map(jobs.map((j) => [j.sourceUrl, j]));
  const fileJob = new Map(fileJobs.map((j) => [j.uploadKey, j]));
  const byUrl = new Map<string, OpenRequest>();
  for (const r of rows) {
    if (added.has(r.id)) continue;
    const j = r.uploadKey ? fileJob.get(r.uploadKey) : job.get(r.sourceUrl);
    // A file's recitation is known by its id; a link's draft by its address.
    const drafted = r.uploadKey ? r.trackId !== null : draft.has(r.sourceUrl);
    const open =
      byUrl.get(r.sourceUrl) ??
      byUrl
        .set(r.sourceUrl, {
          sourceUrl: r.sourceUrl,
          label: r.uploadName ?? linkLabel(r.sourceUrl),
          names: [],
          firstAskedMs: r.createdAt.getTime(),
          sent: sentAgo(r.createdAt.getTime(), now.getTime()),
          site: r.uploadKey ? null : platformName(r.sourceUrl),
          progress: drafted
            ? "draft"
            : j?.status === "failed"
              ? "failed"
              : j && j.status !== "done"
                ? "queued"
                : null,
          error: j?.status === "failed" ? j.error : null,
          file: r.uploadKey ? { id: r.id, size: fileSize(r.uploadBytes ?? 0), note: r.note } : null,
          reciter: r.reciter?.name ?? r.reciterName ?? null,
        })
        .get(r.sourceUrl)!;
    if (!open.names.includes(r.account.name)) open.names.push(r.account.name);
  }
  return [...byUrl.values()];
}

/**
 * The owner turns a link or a file down, for everyone who sent it. A file
 * leaves storage with the decision: nothing else will ever point at it.
 * Null while a worker is on the file's job, which may not be pulled from
 * under it.
 */
export async function declineLink(sourceUrl: string, reason: string | null): Promise<number | null> {
  const kept = reason && reason in DECLINE_REASONS ? (reason as DeclineReason) : null;
  const files = await prisma.linkRequest.findMany({
    where: { sourceUrl, status: "sent", uploadKey: { not: null } },
    select: { uploadKey: true },
  });
  for (const f of files) {
    const key = f.uploadKey!;
    if (await prisma.importJob.findFirst({ where: { uploadKey: key, status: "claimed" }, select: { id: true } })) {
      return null;
    }
    await prisma.importJob.deleteMany({ where: { uploadKey: key, status: { not: "claimed" } } });
    await dropStaged(key);
  }
  // A link a tester queued as they sent it: its job comes out of the queue
  // with the no, unless a worker already has it.
  if (!sourceUrl.startsWith("upload:")) {
    if (await prisma.importJob.findFirst({ where: { sourceUrl, status: "claimed" }, select: { id: true } })) return null;
    await prisma.importJob.deleteMany({ where: { sourceUrl, status: "queued" } });
  }
  const { count } = await prisma.linkRequest.updateMany({
    where: { sourceUrl, status: "sent" },
    data: { status: "declined", reason: kept },
  });
  return count;
}

/** Deletes a waiting file if it is still there, giving its bytes back. */
async function dropStaged(key: string): Promise<void> {
  try {
    // deleteObject releases the bytes it removes; one already gone (the
    // worker deletes a file it has finished with) has none to give back.
    if ((await objectSize(key)) !== null) await deleteObject(key);
  } catch (err) {
    console.error(`link-requests: couldn't delete ${key}`, err);
  }
}

/** The words of the notification: one recitation named, or how many. */
export function addedText(titles: string[], files = false) {
  const [one, many] = files ? ["recitation", "recitations"] : ["link", "links"];
  return titles.length === 1
    ? { title: `Your ${one} is in Layl`, body: titles[0] }
    : { title: `${titles.length} of your ${many} are in Layl`, body: titles.slice(0, 3).join(" · ") };
}

/**
 * Tells everyone whose link has been published since they were last told.
 * Called where publishing happens with the server's keys to hand: the
 * owner's save of a draft (app/api/tracks/[id]) and the owner's Requests
 * list, which catches what the Mac's worker published by itself.
 *
 * Marked told before anything is sent, so a send that hangs can't repeat,
 * and marked whether or not a notification goes: the Add tab is what tells
 * a person without notifications. Everything of one person's published in
 * the same save goes as one notification; otherwise each has its own, at
 * whatever hour it is ready (the owner's word, Dec 8 2026).
 */
export async function tellAdded(now = new Date()): Promise<number> {
  await settleFiles(now);
  const waiting = await prisma.linkRequest.findMany({
    where: { notifiedAt: null },
    select: { id: true, accountId: true, sourceUrl: true, uploadKey: true, trackId: true },
  });
  if (waiting.length === 0) return 0;
  const added = await publishedFor(waiting);
  const ready = waiting.filter((w) => added.has(w.id));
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
  const byAccount = new Map<string, { titles: string[]; files: boolean }>();
  for (const r of ready) {
    const title = titles.get(added.get(r.id)!);
    if (!title) continue;
    const mine = byAccount.get(r.accountId) ?? { titles: [], files: true };
    mine.titles.push(title);
    // "Recitation" only when every one of them was a file; a link among
    // them and "links" is the word the Add tab uses for the list.
    mine.files &&= r.uploadKey !== null;
    byAccount.set(r.accountId, mine);
  }
  let sent = 0;
  for (const [accountId, mine] of byAccount) {
    try {
      sent += await pushLinksAdded(accountId, addedText(mine.titles, mine.files));
    } catch (err) {
      console.error(`link-requests: telling ${accountId} failed`, err);
    }
  }
  return sent;
}

// ---------------------------------------------------------------------------
// Files (Dec 8 2026): "let testers have it".
//
// A tester's own recording has no link, so the phone puts the file straight
// into storage and a row here says it is waiting. Nothing else changes: no
// job exists until the owner's tap, so the worker never sees a file the
// owner hasn't chosen, and the tap is the owner's own upload — gate, draft,
// review — with the reciter the owner picked.
//
// What a stranger's file costs is bounded four ways: its size, two a day
// each, a ceiling on everything waiting, and a week's wait at most. The
// bucket is public, so a waiting file can be fetched by whoever sent it
// until it is added or declined; these bounds are what that is worth.
// ---------------------------------------------------------------------------

/** Everything testers have waiting may not pass this; the whole bucket is 10GB free. */
export const WAITING_FILE_BYTES = 1024 * 1024 * 1024;
/** A file the owner hasn't answered is deleted after this many days. */
export const FILE_WAIT_DAYS = 7;
/**
 * Bytes signed for in a day, across everyone. A signed PUT that is never
 * confirmed sits uncounted until the worker's sweep a day later, so signing
 * itself needs a bound that no row holds. In memory: one process, and a
 * restart only forgets what the sweep will find anyway.
 */
const SIGNED_BYTES_A_DAY = 2 * WAITING_FILE_BYTES;
let signed: { at: number; bytes: number }[] = [];

export type FileRefusal = { ok: false; status: number; error: string };

const sizeWords = `Files up to ${fileSize(TESTER_MAX_FILE_BYTES)}`;

/** The checks that need no bytes: asked at sign and again at confirm. */
async function mayHoldFile(accountId: string, size: number, now: Date): Promise<FileRefusal | null> {
  if (!Number.isInteger(size) || size <= 0) return { ok: false, status: 400, error: "Choose an audio or video file" };
  if (size > TESTER_MAX_FILE_BYTES) return { ok: false, status: 413, error: sizeWords };
  const today = await prisma.linkRequest.count({
    where: { accountId, uploadKey: { not: null }, createdAt: { gt: new Date(now.getTime() - 86_400_000) } },
  });
  if (today >= FILES_PER_DAY) {
    return { ok: false, status: 429, error: `${FILES_PER_DAY} files a day. Try again tomorrow.` };
  }
  const waiting = await prisma.linkRequest.aggregate({
    where: { status: "sent", uploadKey: { not: null }, trackId: null },
    _sum: { uploadBytes: true },
  });
  if ((waiting._sum.uploadBytes ?? 0) + size > WAITING_FILE_BYTES) {
    return { ok: false, status: 507, error: "Files are full for now. Try again later." };
  }
  return null;
}

/**
 * Step one: where the phone may put the file. In production that is the
 * bucket itself, signed for this size and kind only; on a developer's
 * machine, with no bucket, it is this app's own dev-only route.
 */
export async function signFile(
  accountId: string,
  name: unknown,
  size: unknown,
  now = new Date(),
): Promise<{ ok: true; key: string; url: string; contentType: string } | FileRefusal> {
  const ext = stagedExtension(String(name ?? ""));
  if (!ext) return { ok: false, status: 400, error: "Audio or video files only" };
  const bytes = Number(size);
  const refused = await mayHoldFile(accountId, bytes, now);
  if (refused) return refused;

  signed = signed.filter((s) => s.at > now.getTime() - 86_400_000);
  if (signed.reduce((sum, s) => sum + s.bytes, 0) + bytes > SIGNED_BYTES_A_DAY) {
    return { ok: false, status: 507, error: "Files are full for now. Try again later." };
  }

  const key = newStagedKey(ext);
  const contentType = stagedContentType(ext);
  if (directUploadAvailable()) {
    signed.push({ at: now.getTime(), bytes });
    return { ok: true, key, url: await presignPut(key, bytes, contentType), contentType };
  }
  // Never the VM in production: 100MB buffered on a 1GB machine is an outage.
  if (driver !== "local" || process.env.NODE_ENV === "production") {
    return { ok: false, status: 503, error: "Files can't be sent right now" };
  }
  return { ok: true, key, url: `/api/link-requests/file?key=${encodeURIComponent(key)}`, contentType };
}

/** Step two, after the PUT: count the bytes and file the request. */
export async function confirmFile(
  accountId: string,
  key: unknown,
  name: unknown,
  note: unknown,
  reciterInput: { reciterId?: unknown; reciterName?: unknown } = {},
  now = new Date(),
): Promise<SendResult> {
  if (typeof key !== "string" || !STAGED_KEY.test(key)) return { ok: false, status: 400, error: "Invalid upload" };
  // Read before anything is counted: a name refused here leaves the file
  // where it is, for the sheet to send again with the name put right.
  let reciter: TesterReciter | null = null;
  if (namesReciter(reciterInput)) {
    const chosen = await readTesterReciter(reciterInput);
    if (!chosen.ok) return chosen;
    reciter = chosen.reciter;
  }

  // Asked twice (the first answer lost to a dropped connection): theirs
  // already. Anyone else's key, or one the owner's own upload queued, is not
  // theirs to claim.
  const prior = await prisma.linkRequest.findUnique({ where: { uploadKey: key }, select: { accountId: true } });
  if (prior) return prior.accountId === accountId ? { ok: true, note: null } : { ok: false, status: 400, error: "Invalid upload" };
  if (await prisma.importJob.findFirst({ where: { uploadKey: key }, select: { id: true } })) {
    return { ok: false, status: 400, error: "Invalid upload" };
  }

  const size = await objectSize(key);
  if (size === null) return { ok: false, status: 400, error: "The file didn't finish uploading. Try again." };
  const refused = await mayHoldFile(accountId, size, now);
  if (refused) {
    // Never reserved, so reserve-then-delete to leave the count where it was.
    await accountForStagedObject(key).then(() => deleteObject(key)).catch(() => {});
    return refused;
  }
  const uploadName = cleanName(name) || key.slice("staging/".length);
  const said = typeof note === "string" ? note.replace(/\s+/g, " ").trim().slice(0, MAX_NOTE_LENGTH) : "";
  // The row first: its unique key is the lock, so two calls for one file
  // can't both count its bytes (the second finds the row and stops here).
  let id: string;
  try {
    ({ id } = await prisma.linkRequest.create({
      data: {
        accountId,
        sourceUrl: `upload:${key}`,
        uploadKey: key,
        uploadName,
        uploadBytes: size,
        note: said || null,
        reciterId: reciter?.reciterId ?? null,
        reciterName: reciter?.reciterName ?? null,
      },
      select: { id: true },
    }));
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") return { ok: true, note: null };
    throw err;
  }
  try {
    await accountForStagedObject(key);
  } catch (err) {
    // Over the quota: accountForStagedObject has already deleted the file.
    await prisma.linkRequest.delete({ where: { id } }).catch(() => {});
    if (err instanceof StorageQuotaExceededError) {
      return { ok: false, status: 507, error: "Files are full for now. Try again later." };
    }
    throw err;
  }
  // Chosen by the sender (Dec 10 2026): queued now, as the owner's tap would.
  if (reciter) {
    const queued = await queueFile(id, reciter, now);
    if (!queued.ok) return queued;
  }
  return { ok: true, note: null };
}

/** A file's name as a row may show it: no path, no control characters, not endless. */
function cleanName(name: unknown): string {
  if (typeof name !== "string") return "";
  const base = name.split(/[\\/]/).pop() ?? "";
  return base.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 120);
}

/**
 * The owner's tap on a file: queued as the owner's own upload, under the
 * reciter the owner chose. The file names nothing else, so it lands in
 * drafts for review like any upload sent without a surah.
 */
export async function addFile(
  id: string,
  reciter: { reciterId?: string; reciterName?: string },
  now = new Date(),
): Promise<{ ok: true } | FileRefusal> {
  const request = await prisma.linkRequest.findUnique({ where: { id } });
  if (!request?.uploadKey || request.status !== "sent") return { ok: false, status: 404, error: "Not found" };
  if (request.approvedAt) return { ok: true };

  const read = readUploadOptions((k) => (reciter as Record<string, unknown>)[k]);
  if (!read.ok) return { ok: false, status: 400, error: read.error };
  const { reciterId, reciterName } = read.options;
  // Asked here first: queueStagedUpload deletes the file when the reciter
  // can't be resolved, and a slip of the owner's thumb must not cost a
  // tester their recording.
  if (!(await reciterIsResolvable(reciterId, reciterName))) {
    return { ok: false, status: 400, error: "Pick a reciter" };
  }
  if ((await objectSize(request.uploadKey)) === null) {
    await prisma.linkRequest.update({ where: { id }, data: { status: "declined", reason: null } });
    return { ok: false, status: 410, error: "The file is no longer in storage" };
  }

  return queueFile(id, { reciterId, reciterName } as TesterReciter, now);
}

/**
 * A waiting file into the import queue under a reciter: the owner's tap
 * (addFile), or the sender's own choice as they sent it (confirmFile).
 */
async function queueFile(id: string, reciter: TesterReciter, now: Date): Promise<{ ok: true } | FileRefusal> {
  const request = await prisma.linkRequest.findUnique({ where: { id } });
  if (!request?.uploadKey) return { ok: false, status: 404, error: "Not found" };
  const read = readUploadOptions((k) => (reciter as Record<string, unknown>)[k]);
  if (!read.ok) return { ok: false, status: 400, error: read.error };
  // Marked first, and only by one caller: two taps must not make two jobs.
  const mine = await prisma.linkRequest.updateMany({ where: { id, approvedAt: null }, data: { approvedAt: now } });
  if (mine.count === 0) return { ok: true };
  try {
    await queueStagedUpload(request.uploadKey, request.uploadName ?? request.uploadKey, {
      ...read.options,
      ext: request.uploadKey.slice(request.uploadKey.lastIndexOf(".")),
    });
  } catch (err) {
    await prisma.linkRequest.update({ where: { id }, data: { approvedAt: null } });
    throw err;
  }
  return { ok: true };
}

/**
 * Brings each file's row up to what has happened to it since. Run where the
 * owner already is (the Requests list, a publish): the worker at home has no
 * part in these rows.
 *
 *  - a finished job hands over its recitation's id, so the answer outlives
 *    the job's row;
 *  - a queued file whose job is gone without a recitation, or whose
 *    recitation was deleted, is Not added: nothing is left to add;
 *  - a file nobody answered in FILE_WAIT_DAYS is deleted and Not added.
 *
 * A failed job is left alone: the owner sees its error under Requests and
 * decides (Retry in the queue, or Not added).
 */
export async function settleFiles(now = new Date()): Promise<void> {
  const rows = await prisma.linkRequest.findMany({
    where: { status: "sent", uploadKey: { not: null } },
    select: { id: true, uploadKey: true, approvedAt: true, trackId: true, createdAt: true },
  });
  if (rows.length === 0) return;
  const jobs = new Map(
    (
      await prisma.importJob.findMany({
        where: { uploadKey: { in: rows.map((r) => r.uploadKey!) } },
        select: { uploadKey: true, trackId: true },
      })
    ).map((j) => [j.uploadKey, j]),
  );
  const made = rows.flatMap((r) => (r.trackId ? [r.trackId] : []));
  const alive = new Set(
    made.length
      ? (await prisma.track.findMany({ where: { id: { in: made } }, select: { id: true } })).map((t) => t.id)
      : [],
  );
  const gone = (id: string) => prisma.linkRequest.update({ where: { id }, data: { status: "declined", reason: null } });
  for (const r of rows) {
    const key = r.uploadKey!;
    if (r.trackId) {
      if (!alive.has(r.trackId)) await gone(r.id);
    } else if (r.approvedAt) {
      const job = jobs.get(key);
      if (job?.trackId) await prisma.linkRequest.update({ where: { id: r.id }, data: { trackId: job.trackId } });
      // A minute's grace: addFile marks the row before its job exists.
      else if (!job && now.getTime() - r.approvedAt.getTime() > 60_000) {
        await dropStaged(key);
        await gone(r.id);
      }
    } else if (now.getTime() - r.createdAt.getTime() > FILE_WAIT_DAYS * 86_400_000) {
      await dropStaged(key);
      await gone(r.id);
    }
  }
}

/**
 * Before an account's rows go (Delete my data, the owner removing a tester,
 * the tutorial account's reset): the files it has waiting leave storage
 * first. The cascade takes the rows, and a row gone with its file left
 * behind is bytes counted against the quota that nothing points at. A file
 * the owner already queued is the owner's import by now and is left to it.
 */
export async function dropFilesOf(accountId: string): Promise<void> {
  const rows = await prisma.linkRequest.findMany({
    where: { accountId, status: "sent", uploadKey: { not: null }, trackId: null },
    select: { uploadKey: true, approvedAt: true },
  });
  for (const r of rows) {
    const key = r.uploadKey!;
    if (r.approvedAt) {
      // Queued as they sent it (Dec 10 2026) and not yet begun: theirs still,
      // so it leaves with them. A job a worker has is left to finish.
      const { count } = await prisma.importJob.deleteMany({ where: { uploadKey: key, status: "queued" } });
      if (count === 0) continue;
    }
    await dropStaged(key);
  }
}

/** Requests older than this are not looked at for Home's news. */
const NEWS_LOOKBACK_DAYS = 60;

export type AddedNews =
  | { kind: "reciter"; reciter: RequestNewsReciter; trackIds: string[] }
  | { kind: "added"; tracks: PlayerTrack[] };

/**
 * What Home tells this person about what they sent from Add, once
 * (pickAddedNews says which). Own rows only. Null when nothing is new.
 */
export async function addedNews(accountId: string, now = new Date()): Promise<AddedNews | null> {
  const rows = await prisma.linkRequest.findMany({
    where: {
      accountId,
      status: { not: "declined" },
      createdAt: { gte: new Date(now.getTime() - NEWS_LOOKBACK_DAYS * 86_400_000) },
    },
    select: { id: true, sourceUrl: true, uploadKey: true, trackId: true, createdAt: true },
  });
  if (!rows.length) return null;
  const answers = await publishedFor(rows);
  const ids = [...new Set(answers.values())];
  if (!ids.length) return null;
  const [tracks, heard] = await Promise.all([
    prisma.track.findMany({
      where: { id: { in: ids }, publishedAt: { not: null }, reciter: { hiddenAt: null } },
      select: { id: true, reciterId: true, publishedAt: true },
    }),
    prisma.trackState.findMany({
      where: { accountId, trackId: { in: ids }, lastPlayedAt: { not: null } },
      select: { trackId: true },
    }),
  ]);
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const played = new Set(heard.map((h) => h.trackId));
  const answered: AnsweredRequest[] = rows.flatMap((r) => {
    const t = byId.get(answers.get(r.id) ?? "");
    return t?.publishedAt
      ? [{ askedAt: r.createdAt, trackId: t.id, reciterId: t.reciterId, publishedAt: t.publishedAt, heard: played.has(t.id) }]
      : [];
  });
  const reciterIds = [...new Set(answered.map((a) => a.reciterId))];
  const firsts = reciterIds.length
    ? await prisma.track.groupBy({
        by: ["reciterId"],
        where: { reciterId: { in: reciterIds }, publishedAt: { not: null } },
        _min: { publishedAt: true },
      })
    : [];
  const firstPublished = new Map(firsts.flatMap((f) => (f._min.publishedAt ? [[f.reciterId, f._min.publishedAt] as const] : [])));
  const pick = pickAddedNews(answered, firstPublished, now);
  if (!pick) return null;
  if (pick.kind === "reciter") {
    const r = await prisma.reciter.findFirst({
      where: { id: pick.reciterId, hiddenAt: null },
      // Surahs, not recitations, as the hand-kept sheet counts them.
      select: {
        id: true,
        name: true,
        honorific: true,
        photoUrl: true,
        tracks: { where: { publishedAt: { not: null } }, select: { surahNumber: true }, distinct: ["surahNumber"] },
      },
    });
    if (r && r.tracks.length > 0) {
      return {
        kind: "reciter",
        reciter: { id: r.id, name: r.name, honorific: r.honorific, photoUrl: r.photoUrl, count: r.tracks.length },
        trackIds: pick.trackIds,
      };
    }
  }
  const found = new Map((await getTracksByIds(pick.trackIds)).map((t) => [t.id, t]));
  const shown = pick.trackIds.flatMap((id) => found.get(id) ?? []);
  return shown.length ? { kind: "added", tracks: shown } : null;
}
