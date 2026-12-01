import { ownerOnly } from "@/lib/owner-only";
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { deleteObject, putObject, storageKeyFor } from "@/lib/storage";
import { PHOTO_SHORT_EDGE, shrinkImage } from "@/lib/image-shrink";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const ALLOWED_EXT = new Set([".jpg", ".jpeg", ".png", ".webp", ".avif", ".gif"]);
const MAX_BYTES = 8 * 1024 * 1024;

const CONTENT_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
};

/**
 * Uploads a reciter photo. Manual only — no attempt is made to lift one from a
 * video thumbnail, which would just capture whatever frame happened to be first.
 */
export async function POST(req: Request, ctx: Ctx) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const { id } = await ctx.params;

  const reciter = await prisma.reciter.findUnique({
    where: { id },
    select: { id: true, photoUrl: true, bandPhotoUrl: true },
  });
  if (!reciter) {
    return NextResponse.json({ error: "Reciter not found" }, { status: 404 });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected an image upload" }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: "Choose an image" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      { error: `Image is too large (max ${MAX_BYTES / 1024 / 1024}MB).` },
      { status: 413 },
    );
  }

  const ext = path.extname(file.name).toLowerCase();
  if (!ALLOWED_EXT.has(ext)) {
    return NextResponse.json(
      { error: `Unsupported image type "${ext || "unknown"}".` },
      { status: 400 },
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const uploadedType = CONTENT_TYPES[ext] ?? "application/octet-stream";

  /*
   * Capped and re-encoded on the way in.
   *
   * The cropper already does this on the client — see OUTPUT_SIZE in
   * components/reciter-photo-cropper.tsx — so this is for the uploads that
   * bypass it, which arrived at whatever the camera or the web produced. A
   * portrait stored at 1120x1020 is drawn at 44px in most of the app, and
   * seven of them on home were three times the page's JavaScript.
   *
   * Falls back to what was uploaded when `shrinkImage` declines: an image
   * already small enough to gain nothing, or one ffmpeg could not read, in
   * which case the upload should still succeed as it always did.
   */
  const shrunk = await shrinkImage(buffer, uploadedType, PHOTO_SHORT_EDGE);
  const image = shrunk ?? { buffer, contentType: uploadedType, ext: ext.slice(1) };

  const photoUrl = await putObject(
    `reciters/${randomUUID()}.${image.ext}`,
    image.buffer,
    image.contentType,
  );

  const updated = await prisma.reciter.update({
    where: { id },
    // A new photo replaces the band's wide shot too (Reciter.bandPhotoUrl),
    // or the page's top would go on showing the picture just replaced.
    data: { photoUrl, bandPhotoUrl: null },
  });

  // Drop the previous upload only after the row points at the new one, so a
  // failure here leaves a stray file rather than a broken image.
  for (const previous of [reciter.photoUrl, reciter.bandPhotoUrl].map(storageKeyFor)) {
    if (!previous) continue;
    await deleteObject(previous).catch((err) => {
      console.error(`failed to delete old reciter photo ${previous}`, err);
    });
  }

  return NextResponse.json({ ok: true, reciter: updated });
}

/** Removes the photo, falling the UI back to the generated initials avatar. */
export async function DELETE(req: Request, ctx: Ctx) {
  const denied = await ownerOnly(req);
  if (denied) return denied;
  const { id } = await ctx.params;

  const reciter = await prisma.reciter.findUnique({
    where: { id },
    select: { id: true, photoUrl: true, bandPhotoUrl: true },
  });
  if (!reciter) {
    return NextResponse.json({ error: "Reciter not found" }, { status: 404 });
  }

  await prisma.reciter.update({ where: { id }, data: { photoUrl: null, bandPhotoUrl: null } });

  for (const key of [reciter.photoUrl, reciter.bandPhotoUrl].map(storageKeyFor)) {
    if (!key) continue;
    await deleteObject(key).catch((err) => {
      console.error(`failed to delete reciter photo ${key}`, err);
    });
  }

  return NextResponse.json({ ok: true });
}
