import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { normalizeAyahRange } from "@/lib/parse-title";
import { prisma } from "@/lib/prisma";
import { putObject } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const ALLOWED_EXT = new Set([".mp3", ".m4a", ".aac", ".ogg", ".opus", ".wav"]);
const MAX_BYTES = 300 * 1024 * 1024;

const AUDIO_TYPES: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".ogg": "audio/ogg",
  ".opus": "audio/opus",
  ".wav": "audio/wav",
};

export async function POST(req: Request) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected a file upload" }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: "Choose an audio file" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      { error: `File is too large (max ${MAX_BYTES / 1024 / 1024}MB).` },
      { status: 413 },
    );
  }

  const ext = path.extname(file.name).toLowerCase();
  if (!ALLOWED_EXT.has(ext)) {
    return NextResponse.json(
      { error: `Unsupported file type "${ext || "unknown"}".` },
      { status: 400 },
    );
  }

  const title = String(form.get("title") ?? "").trim();
  if (!title) {
    return NextResponse.json({ error: "Title is required" }, { status: 400 });
  }

  const reciterId = String(form.get("reciterId") ?? "").trim();
  const reciterName = String(form.get("reciterName") ?? "").trim();
  const reciter = reciterId
    ? await prisma.reciter.findUnique({
        where: { id: reciterId },
        select: { id: true },
      })
    : reciterName
      ? await prisma.reciter.upsert({
          where: { name: reciterName },
          create: { name: reciterName },
          update: {},
          select: { id: true },
        })
      : null;

  if (!reciter) {
    return NextResponse.json(
      { error: "Pick an existing reciter or enter a new name." },
      { status: 400 },
    );
  }

  const surahNameRaw = String(form.get("surahName") ?? "").trim();
  const surahNumberRaw = String(form.get("surahNumber") ?? "").trim();
  const surahNumber = surahNumberRaw ? Number(surahNumberRaw) : null;
  if (
    surahNumber !== null &&
    (!Number.isInteger(surahNumber) || surahNumber < 1 || surahNumber > 114)
  ) {
    return NextResponse.json(
      { error: "Surah number must be between 1 and 114." },
      { status: 400 },
    );
  }

  const parseAyah = (key: string): number | null => {
    const raw = String(form.get(key) ?? "").trim();
    if (!raw) return null;
    const n = Number(raw);
    return Number.isInteger(n) && n >= 1 && n <= 286 ? n : null;
  };
  const { ayahStart, ayahEnd } = normalizeAyahRange(
    parseAyah("ayahStart"),
    parseAyah("ayahEnd"),
  );

  const buffer = Buffer.from(await file.arrayBuffer());
  const audioUrl = await putObject(
    `audio/${randomUUID()}${ext}`,
    buffer,
    AUDIO_TYPES[ext] ?? "application/octet-stream",
  );

  const track = await prisma.track.create({
    data: {
      reciterId: reciter.id,
      title,
      surahName: surahNameRaw || null,
      surahNumber,
      ayahStart,
      ayahEnd,
      audioUrl,
      // Duration is filled in by the browser once the file first plays.
      durationSeconds: 0,
    },
  });

  return NextResponse.json({ ok: true, track });
}
