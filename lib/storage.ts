/**
 * Storage adapter.
 *
 * STORAGE_DRIVER="local"  -> files land in ./storage, served by /api/files/[...key]
 * STORAGE_DRIVER="r2"     -> files go to Cloudflare R2 over the S3 API
 *
 * Both drivers implement the same interface, so deploying is a one-env-var change.
 * Node runtime only (uses fs + streams) — never import this from middleware.
 */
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
 * object can be deleted.
 *
 * Null for anything we don't own — a public R2 base URL, or the upstream audio
 * links the seeder writes. Callers use that to mean "there is nothing here to
 * delete", which is exactly right for a file that was never ours.
 */
export function storageKeyFor(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.startsWith(FILES_PREFIX) ? url.slice(FILES_PREFIX.length) : null;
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

export async function putObject(
  key: string,
  body: Buffer,
  contentType: string,
): Promise<string> {
  assertSafeKey(key);

  if (driver === "r2") {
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
  } else {
    const dest = path.join(LOCAL_ROOT, key);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, body);
  }

  return publicUrl(key);
}

export async function deleteObject(key: string): Promise<void> {
  assertSafeKey(key);

  if (driver === "r2") {
    const { DeleteObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await r2();
    await client.send(
      new DeleteObjectCommand({
        Bucket: requireEnv("R2_BUCKET_NAME"),
        Key: key,
      }),
    );
    return;
  }

  await fs.rm(path.join(LOCAL_ROOT, key), { force: true });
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
