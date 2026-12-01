/**
 * Storage adapter.
 *
 * STORAGE_DRIVER="local"  -> files land in ./storage, served by /api/files/[...key]
 * STORAGE_DRIVER="r2"     -> files go to Cloudflare R2 over the S3 API
 *
 * Both drivers implement the same interface, so deploying is a one-env-var change.
 * Node runtime only (uses fs + streams) — never import this from middleware.
 */
import { createHash } from "node:crypto";
import { createReadStream, promises as fs } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";

export type Driver = "local" | "r2";

export const driver: Driver =
  process.env.STORAGE_DRIVER === "r2" ? "r2" : "local";

const LOCAL_ROOT = path.join(process.cwd(), "storage");

export type RangeRequest = { start: number; end: number };

export type ObjectBody = {
  stream: ReadableStream<Uint8Array>;
  contentType: string;
  /** Total size of the object, not of the returned slice. */
  size: number;
  /** Present only when a range was requested and honoured. */
  range?: RangeRequest;
};

/** Guards against `../` escaping the storage root or bucket prefix. */
function assertSafeKey(key: string): void {
  if (!key || key.startsWith("/") || key.includes("..") || key.includes("\0")) {
    throw new Error(`Unsafe storage key: ${key}`);
  }
}

// ---------------------------------------------------------------- R2 client

let cachedR2: import("@aws-sdk/client-s3").S3Client | null = null;

async function r2() {
  if (cachedR2) return cachedR2;
  const { S3Client } = await import("@aws-sdk/client-s3");
  const accountId = requireEnv("R2_ACCOUNT_ID");
  cachedR2 = new S3Client({
    region: "auto",
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: requireEnv("R2_ACCESS_KEY_ID"),
      secretAccessKey: requireEnv("R2_SECRET_ACCESS_KEY"),
    },
  });
  return cachedR2;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} is required when STORAGE_DRIVER="r2". Set it in .env, or use STORAGE_DRIVER="local" for development.`,
    );
  }
  return value;
}

// ------------------------------------------------------------------- public

/**
 * The URL to hand to an <audio> tag or <img>. Local files and private R2
 * buckets both go through our own /api/files proxy so range requests work;
 * a public R2 bucket or custom domain is linked directly.
 */
export function publicUrl(key: string): string {
  assertSafeKey(key);
  if (driver === "r2") {
    const base = process.env.R2_PUBLIC_BASE_URL;
    if (base) return `${base.replace(/\/+$/, "")}/${key}`;
  }
  return `/api/files/${key}`;
}

const FILES_PREFIX = "/api/files/";

/**
 * The inverse of publicUrl: recovers the storage key from a stored URL so the
 * object can be read back or deleted.
 *
 * **Both** shapes publicUrl can produce are ours: the /api/files proxy, and —
 * when R2_PUBLIC_BASE_URL is set — a direct link into our own bucket. The
 * second used to return null here, on the reading that an absolute URL is
 * somebody else's. That was harmless only while nothing set the variable.
 *
 * It stops being harmless the moment audio is served straight from R2, which
 * is the whole point of setting it: egress on a free GCE instance is 1GB/month
 * against ~28MB per recitation, so the audio cannot come through the app. With
 * that flipped and this returning null, every caller needing the key to *read*
 * a file (peaks, silences, sections, edit, split) fails, and every caller
 * needing it to *delete* one leaks the object silently — storage the quota
 * counts and no track points at, invisible to reciter pruning because no row
 * ever referenced it.
 *
 * Both shapes are matched rather than one, because the database holds both:
 * tracks stored before the switch carry /api/files URLs and keep working.
 *
 * Still null for anything genuinely not ours — the upstream mp3quran links the
 * seeder writes — which is what callers read as "nothing here to delete".
 */
export function storageKeyFor(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith(FILES_PREFIX)) return url.slice(FILES_PREFIX.length);

  // Read at call time, and trailing-slash-normalised, to match publicUrl
  // exactly — the two must agree or a key round-trips to something else.
  const base = process.env.R2_PUBLIC_BASE_URL?.trim().replace(/\/+$/, "");
  if (base && url.startsWith(`${base}/`)) return url.slice(base.length + 1);

  return null;
}

/**
 * Copies an object onto local disk.
 *
 * ffmpeg works on paths, not streams, so anything that inspects or rewrites
 * audio has to land it somewhere first. Returns false when the object is gone,
 * which callers report rather than treat as a crash.
 */
export async function downloadToFile(
  key: string,
  filePath: string,
): Promise<boolean> {
  const object = await getObject(key);
  if (!object) return false;

  const { createWriteStream } = await import("node:fs");
  const { Readable: NodeReadable } = await import("node:stream");
  const { pipeline } = await import("node:stream/promises");

  await pipeline(
    NodeReadable.fromWeb(
      object.stream as Parameters<typeof NodeReadable.fromWeb>[0],
    ),
    createWriteStream(filePath),
  );
  return true;
}

export class StorageQuotaExceededError extends Error {
  constructor(usedBytes: number, limitBytes: number) {
    super(
      `Storage quota reached (${(usedBytes / 1024 / 1024).toFixed(0)}MB of ` +
        `${(limitBytes / 1024 / 1024).toFixed(0)}MB used). Delete a recitation ` +
        `you don't need and try again.`,
    );
    this.name = "StorageQuotaExceededError";
  }
}

/**
 * Hard ceiling on total stored bytes, enforced before every R2 write.
 *
 * The R2 free tier is 10GB — this defaults under that so a shared
 * ADMIN_PASSWORD (see lib/auth.ts) in the wrong hands can't run up a bill by
 * uploading in a loop. Cloudflare has no server-side spend cap for R2, so this
 * is the actual stop; a billing alert only notifies after the fact.
 */
const DEFAULT_QUOTA_BYTES = 8 * 1024 * 1024 * 1024;

function quotaBytes(): bigint {
  const raw = process.env.STORAGE_QUOTA_BYTES;
  const parsed = raw ? Number(raw) : NaN;
  return BigInt(
    Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : DEFAULT_QUOTA_BYTES,
  );
}

/** The ceiling writes are held to, for showing beside what is used. */
export function storageQuotaBytes(): bigint {
  return quotaBytes();
}

/** Total bytes currently reserved against the quota. */
export async function storageUsedBytes(): Promise<bigint> {
  if (driver !== "r2") return BigInt(0);
  const { prisma } = await import("@/lib/prisma");
  const row = await prisma.storageUsage.findUnique({ where: { id: 1 } });
  return row?.bytesUsed ?? BigInt(0);
}

/**
 * Adds up what the bucket actually holds, by listing it.
 *
 * `storageUsedBytes` reads a running total that `reserveBytes`/`releaseBytes`
 * maintain, which is what makes the quota check cheap enough to sit in front of
 * every write. A running total is only true while every write goes through it,
 * and it drifts in the dangerous direction: objects that arrived another way,
 * or a counter that was never seeded, leave it reading *low*, so the guard
 * meant to stop a Cloudflare bill quietly stops guarding. Measured Sep 2026 it
 * read 0 against a bucket holding the entire library.
 *
 * This is the slow, authoritative answer. Listing returns metadata only — no
 * object bodies — so it costs class-B operations rather than egress, but it is
 * a round trip per 1000 keys and has no business on the request path.
 * `pnpm storage:reconcile` is what calls it.
 */
export async function measureStoredBytes(): Promise<bigint> {
  if (driver !== "r2") return BigInt(0);

  const { ListObjectsV2Command } = await import("@aws-sdk/client-s3");
  const client = await r2();
  const Bucket = requireEnv("R2_BUCKET_NAME");

  let total = BigInt(0);
  let ContinuationToken: string | undefined;

  do {
    const page = await client.send(
      new ListObjectsV2Command({ Bucket, ContinuationToken }),
    );
    for (const object of page.Contents ?? []) {
      total += BigInt(object.Size ?? 0);
    }
    // NextContinuationToken is only meaningful while IsTruncated; reading it
    // unconditionally would loop on a bucket that ends exactly on a page.
    ContinuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (ContinuationToken);

  return total;
}

/**
 * Overwrites the running total with a measured one.
 *
 * Deliberately a plain assignment rather than a delta: the point of a
 * reconcile is that the existing value is not trusted, so adding to it would
 * carry the error forward. An upload landing between the measurement and this
 * write is lost from the count, which is why this is a manual command on a
 * single-admin app and not something scheduled.
 */
export async function setStorageUsedBytes(bytes: bigint): Promise<void> {
  const { prisma } = await import("@/lib/prisma");
  await prisma.$executeRaw`
    INSERT INTO "StorageUsage" ("id", "bytesUsed") VALUES (1, ${bytes})
    ON CONFLICT ("id") DO UPDATE SET "bytesUsed" = ${bytes}
  `;
}

/**
 * Claims `amount` bytes against the quota, or returns false if that would
 * cross it.
 *
 * The check and the increment are one conditional UPDATE rather than a read
 * followed by a write, which is what makes this safe under concurrency: two
 * uploads racing can't both see room that only one of them can have. Postgres
 * serialises the row update, so the second one's WHERE clause sees the first
 * one's bytes and matches zero rows.
 */
async function reserveBytes(amount: number): Promise<boolean> {
  const { prisma } = await import("@/lib/prisma");
  const limit = quotaBytes();

  await prisma.$executeRaw`
    INSERT INTO "StorageUsage" ("id", "bytesUsed") VALUES (1, 0)
    ON CONFLICT ("id") DO NOTHING
  `;

  const updated = await prisma.$executeRaw`
    UPDATE "StorageUsage"
    SET "bytesUsed" = "bytesUsed" + ${BigInt(amount)}
    WHERE "id" = 1 AND "bytesUsed" + ${BigInt(amount)} <= ${limit}
  `;
  return updated > 0;
}

/**
 * Returns bytes to the quota after a delete, or after a write that failed
 * once its bytes were already claimed.
 *
 * Clamped at zero: a double release would otherwise drive the counter
 * negative and hand out storage that isn't there.
 */
async function releaseBytes(amount: number): Promise<void> {
  const { prisma } = await import("@/lib/prisma");
  await prisma.$executeRaw`
    UPDATE "StorageUsage"
    SET "bytesUsed" = GREATEST("bytesUsed" - ${BigInt(amount)}, 0)
    WHERE "id" = 1
  `;
}

export async function putObject(
  key: string,
  body: Buffer,
  contentType: string,
): Promise<string> {
  assertSafeKey(key);

  if (driver === "r2") {
    // Claimed before the upload, not after: reserving first means a burst of
    // concurrent uploads can't collectively overshoot while each is still
    // in flight and none has been counted yet.
    if (!(await reserveBytes(body.length))) {
      throw new StorageQuotaExceededError(
        Number(await storageUsedBytes()),
        Number(quotaBytes()),
      );
    }

    try {
      const { PutObjectCommand } = await import("@aws-sdk/client-s3");
      const client = await r2();
      await client.send(
        new PutObjectCommand({
          Bucket: requireEnv("R2_BUCKET_NAME"),
          Key: key,
          Body: body,
          ContentType: contentType,
        }),
      );
    } catch (err) {
      // The bytes were never written, so they must not stay claimed —
      // otherwise a run of failed uploads would exhaust the quota with
      // storage nobody is using.
      await releaseBytes(body.length);
      throw err;
    }
  } else {
    const dest = path.join(LOCAL_ROOT, key);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, body);
  }

  return publicUrl(key);
}

/**
 * Where /api/artwork keeps the lock-screen square drawn from a picture.
 * Here so the route and deleteObject derive it one way.
 */
export function artworkSquareKey(pictureKey: string): string {
  // A cover's square is drawn whole (`wholeCoverArtwork`, Dec 1 2026) and
  // keyed apart from the cropped squares made before, so none is reused.
  const style = pictureKey.startsWith("covers/") ? "whole:" : "";
  return `artwork/${createHash("sha1").update(style + pictureKey).digest("hex")}.jpg`;
}

export async function deleteObject(key: string): Promise<void> {
  assertSafeKey(key);

  // A picture takes its lock-screen square with it. Nothing else ever deleted
  // artwork/, so every replaced photo, removed cover or deleted reciter left
  // one behind, counted against the quota and still served at its old
  // signed address. A key with no square costs one lookup.
  if (/\.(jpe?g|png|webp|gif|heic|avif)$/i.test(key) && !key.startsWith("artwork/")) {
    await deleteObject(artworkSquareKey(key)).catch(() => {});
  }

  if (driver === "r2") {
    // Asked before the delete, since afterwards there is nothing left to
    // measure. Without this the quota would only ever climb, and deleting a
    // track would free space in the bucket but not the right to use it.
    const size = await objectSize(key);

    const { DeleteObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await r2();
    await client.send(
      new DeleteObjectCommand({
        Bucket: requireEnv("R2_BUCKET_NAME"),
        Key: key,
      }),
    );

    if (size !== null) await releaseBytes(size);
    return;
  }

  await fs.rm(path.join(LOCAL_ROOT, key), { force: true });
}

// ------------------------------------------------------- phone → R2 direct

/**
 * Whether the phone can send an upload straight to the bucket.
 *
 * Until Nov 2026 every uploaded byte went phone → e2-micro → R2. The route
 * read the whole multipart body into memory and then copied it into a Buffer,
 * so a 300MB recording held roughly twice that on a 1GB machine already
 * carrying Next — and a phone locking mid-upload started it again from zero
 * over the slowest leg there is. A presigned PUT takes the VM out of the byte
 * path entirely; the VM only signs, then counts what arrived.
 */
export function directUploadAvailable(): boolean {
  return driver === "r2";
}

/**
 * A URL the browser can PUT exactly `size` bytes of `contentType` to, at `key`.
 *
 * Content-Length is signed, so the URL cannot be reused to store a larger file
 * than the one that was checked against the upload limit. Nothing is reserved
 * against the quota here — see `accountForStagedObject` for why that waits
 * until the bytes are really there.
 */
export async function presignPut(
  key: string,
  size: number,
  contentType: string,
  expiresInSeconds = 60 * 60,
): Promise<string> {
  assertSafeKey(key);
  if (driver !== "r2") throw new Error("Direct upload needs STORAGE_DRIVER=r2");
  const [{ PutObjectCommand }, { getSignedUrl }] = await Promise.all([
    import("@aws-sdk/client-s3"),
    import("@aws-sdk/s3-request-presigner"),
  ]);
  const client = await r2();
  return getSignedUrl(
    client,
    new PutObjectCommand({
      Bucket: requireEnv("R2_BUCKET_NAME"),
      Key: key,
      ContentType: contentType,
      ContentLength: size,
    }),
    { expiresIn: expiresInSeconds, signableHeaders: new Set(["content-length", "content-type"]) },
  );
}

/**
 * Counts an object the phone PUT directly, or deletes it if there's no room.
 *
 * Reserved on arrival rather than at signing time because a signature that is
 * never used would otherwise hold its bytes forever: there is no event for
 * "the phone gave up". The cost is a window, between the PUT landing and this,
 * where up to one upload's worth of bytes is in the bucket uncounted — bounded
 * by the signed Content-Length and the presign route's rate limit. Objects
 * that are never accounted for are swept by `sweepUnaccountedStaging`.
 *
 * Returns the object's size, or null when nothing is at `key`.
 */
export async function accountForStagedObject(key: string): Promise<number | null> {
  const size = await objectSize(key);
  if (size === null) return null;
  if (driver === "r2" && !(await reserveBytes(size))) {
    await deleteUnaccounted(key);
    throw new StorageQuotaExceededError(Number(await storageUsedBytes()), Number(quotaBytes()));
  }
  return size;
}

/** Deletes without returning bytes to the quota: they were never claimed. */
async function deleteUnaccounted(key: string): Promise<void> {
  assertSafeKey(key);
  if (driver !== "r2") {
    await fs.rm(path.join(LOCAL_ROOT, key), { force: true });
    return;
  }
  const { DeleteObjectCommand } = await import("@aws-sdk/client-s3");
  const client = await r2();
  await client.send(new DeleteObjectCommand({ Bucket: requireEnv("R2_BUCKET_NAME"), Key: key }));
}

/**
 * Deletes staged uploads older than `olderThanMs` that no job points at.
 *
 * Those are direct PUTs whose confirm never came — the tab closed between the
 * bytes landing and the queue call. They were never reserved, so they are
 * removed without a release; a staged object that *does* have a job was
 * reserved and is left to the job's own lifecycle.
 */
export async function sweepUnaccountedStaging(
  isReferenced: (key: string) => Promise<boolean>,
  olderThanMs = 24 * 60 * 60 * 1000,
): Promise<number> {
  if (driver !== "r2") return 0;
  const { ListObjectsV2Command } = await import("@aws-sdk/client-s3");
  const client = await r2();
  const Bucket = requireEnv("R2_BUCKET_NAME");
  const cutoff = Date.now() - olderThanMs;
  let removed = 0;
  let ContinuationToken: string | undefined;
  do {
    const page = await client.send(
      new ListObjectsV2Command({ Bucket, Prefix: "staging/", ContinuationToken }),
    );
    for (const object of page.Contents ?? []) {
      if (!object.Key || (object.LastModified?.getTime() ?? Date.now()) > cutoff) continue;
      if (await isReferenced(object.Key)) continue;
      await deleteUnaccounted(object.Key);
      removed++;
    }
    ContinuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (ContinuationToken);
  return removed;
}

/**
 * Fetch an object, optionally a byte range.
 *
 * Range support is not optional here: iOS Safari refuses to seek in an audio
 * element unless the server honours Range, and will often not play at all.
 */
export async function getObject(
  key: string,
  range?: RangeRequest,
): Promise<ObjectBody | null> {
  assertSafeKey(key);

  if (driver === "r2") {
    const { GetObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await r2();
    try {
      const res = await client.send(
        new GetObjectCommand({
          Bucket: requireEnv("R2_BUCKET_NAME"),
          Key: key,
          Range: range ? `bytes=${range.start}-${range.end}` : undefined,
        }),
      );
      if (!res.Body) return null;

      // ContentRange looks like "bytes 0-1023/4096" — the total is after the slash.
      const total = res.ContentRange
        ? Number(res.ContentRange.split("/")[1])
        : (res.ContentLength ?? 0);

      return {
        stream: (res.Body as Readable | ReadableStream<Uint8Array>) instanceof
        Readable
          ? Readable.toWeb(res.Body as Readable) as ReadableStream<Uint8Array>
          : (res.Body as ReadableStream<Uint8Array>),
        contentType: res.ContentType ?? guessContentType(key),
        size: total,
        range,
      };
    } catch (err) {
      if (isNotFound(err)) return null;
      throw err;
    }
  }

  const filePath = path.join(LOCAL_ROOT, key);
  let stat;
  try {
    stat = await fs.stat(filePath);
  } catch {
    return null;
  }
  if (!stat.isFile()) return null;

  const nodeStream = range
    ? createReadStream(filePath, { start: range.start, end: range.end })
    : createReadStream(filePath);

  return {
    stream: Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>,
    contentType: guessContentType(key),
    size: stat.size,
    range,
  };
}

export async function objectSize(key: string): Promise<number | null> {
  assertSafeKey(key);

  if (driver === "r2") {
    const { HeadObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await r2();
    try {
      const res = await client.send(
        new HeadObjectCommand({
          Bucket: requireEnv("R2_BUCKET_NAME"),
          Key: key,
        }),
      );
      return res.ContentLength ?? null;
    } catch (err) {
      if (isNotFound(err)) return null;
      throw err;
    }
  }

  try {
    const stat = await fs.stat(path.join(LOCAL_ROOT, key));
    return stat.isFile() ? stat.size : null;
  } catch {
    return null;
  }
}

function isNotFound(err: unknown): boolean {
  const name = (err as { name?: string })?.name;
  const status = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata
    ?.httpStatusCode;
  return name === "NoSuchKey" || name === "NotFound" || status === 404;
}

const CONTENT_TYPES: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".ogg": "audio/ogg",
  ".opus": "audio/opus",
  ".wav": "audio/wav",
  ".flac": "audio/flac",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

export function guessContentType(key: string): string {
  return CONTENT_TYPES[path.extname(key).toLowerCase()] ?? "application/octet-stream";
}
