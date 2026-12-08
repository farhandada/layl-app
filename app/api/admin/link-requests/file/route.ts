import { NextResponse } from "next/server";
import { ownerOnly } from "@/lib/owner-only";
import { prisma } from "@/lib/prisma";
import { driver, getObject, guessContentType, publicUrl } from "@/lib/storage";

export const runtime = "nodejs";

/**
 * The owner hears a sent file before choosing its reciter: nothing in the
 * file says who is reciting, and that name is never guessed.
 *
 * In production this only points the phone at the bucket, so the audio
 * never passes through the VM; on a developer's machine it reads the file
 * off the disk.
 */
export async function GET(req: Request) {
  const refused = await ownerOnly(req);
  if (refused) return refused;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  const request = await prisma.linkRequest.findUnique({ where: { id }, select: { uploadKey: true } });
  if (!request?.uploadKey) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (driver === "r2") return NextResponse.redirect(publicUrl(request.uploadKey), 307);
  const object = await getObject(request.uploadKey);
  if (!object) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return new Response(object.stream as unknown as BodyInit, {
    headers: { "Content-Type": guessContentType(request.uploadKey), "Content-Length": String(object.size) },
  });
}
