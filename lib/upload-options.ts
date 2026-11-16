/**
 * The Add form's upload options, read from wherever they arrived.
 *
 * Two routes take an upload: the multipart one, where the file rides along
 * with the fields, and the direct one, where the phone has already PUT the
 * file to storage and sends the fields as JSON. Both used to be one route that
 * hand-parsed fifteen fields; a second copy of that would be exactly the drift
 * CLAUDE.md warns about, so both read through this.
 */
import { normalizeAyahRange } from "@/lib/parse-title";
import type { UploadBody } from "@/lib/upload-pipeline";

type Read = (key: string) => unknown;

export type UploadOptions = Omit<UploadBody, "ext">;

export function readUploadOptions(
  read: Read,
): { ok: true; options: UploadOptions } | { ok: false; error: string } {
  const text = (key: string) => {
    const v = read(key);
    return v === undefined || v === null ? "" : String(v).trim();
  };
  const flag = (key: string, fallback: boolean) => {
    const v = text(key);
    return v ? v === "true" : fallback;
  };

  const surahNumberRaw = text("surahNumber");
  const surahNumber = surahNumberRaw ? Number(surahNumberRaw) : null;
  if (
    surahNumber !== null &&
    (!Number.isInteger(surahNumber) || surahNumber < 1 || surahNumber > 114)
  ) {
    return { ok: false, error: "Surah number must be between 1 and 114." };
  }

  const ayah = (key: string): number | null => {
    const raw = text(key);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isInteger(n) && n >= 1 && n <= 286 ? n : null;
  };
  const { ayahStart, ayahEnd } = normalizeAyahRange(ayah("ayahStart"), ayah("ayahEnd"));

  /**
   * Every Al-Fatihah opening to cut out, as offsets in the uploaded file. A
   * Taraweeh recording says Fatihah once per rakah, hence a list. Accepted as
   * a JSON string (multipart carries strings) or as the array itself.
   */
  let excludeRanges: { startSeconds: number; endSeconds: number }[] | null = null;
  const rawRanges = read("excludeRanges");
  try {
    const parsed =
      typeof rawRanges === "string" && rawRanges.trim() ? JSON.parse(rawRanges) : rawRanges;
    if (Array.isArray(parsed)) {
      const ranges = parsed
        .map((r) => {
          const start = Number((r as Record<string, unknown>)?.startSeconds);
          const end = Number((r as Record<string, unknown>)?.endSeconds);
          return Number.isFinite(start) && Number.isFinite(end) && end > start
            ? { startSeconds: start, endSeconds: end }
            : null;
        })
        .filter((r): r is { startSeconds: number; endSeconds: number } => r !== null);
      if (ranges.length > 0) excludeRanges = ranges;
    }
  } catch {
    // A malformed range means no cut rather than a failed upload.
  }

  return {
    ok: true,
    options: {
      // Optional: an upload with no title is one the recitation itself names
      // (lib/upload-pipeline.ts), or Needs tagging when it can't.
      title: text("title") || undefined,
      reciterId: text("reciterId") || undefined,
      reciterName: text("reciterName") || undefined,
      surahName: text("surahName") || null,
      surahNumber,
      ayahStart,
      ayahEnd,
      excludeRanges,
      splitOnUpload: flag("splitOnUpload", false),
      combineContinuations: flag("combineContinuations", true),
      trimSilence: flag("trimSilence", true),
      // Defaults true when absent, matching the schema: an older client that
      // doesn't send the field gets the behaviour it had before there was one.
      analyzeAudio: flag("analyzeAudio", true),
    },
  };
}
