"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Link2, Loader2, Upload } from "lucide-react";
import { SURAH_NAMES } from "@/lib/surahs";
import { extractReciter } from "@/lib/extract-reciter";
import { parseTitle } from "@/lib/parse-title";
import { AyahField, Field, SurahField } from "@/components/metadata-fields";
import { formatTime, type ReciterSummary } from "@/lib/types";

type Mode = "link" | "file";

type SurahCandidate = {
  number: number;
  name: string;
  ayahStart: number | null;
  ayahEnd: number | null;
};

type Detected = {
  surahNumber: number | null;
  surahName: string | null;
  ayahStart: number | null;
  ayahEnd: number | null;
  reciterName: string | null;
  reciterId: string | null;
  /** Every surah named. More than one means the upload spans several. */
  candidates: SurahCandidate[];
};

type ProbeResult = {
  title: string;
  durationSeconds: number;
  thumbnailUrl: string | null;
  uploader: string | null;
  sourceUrl: string;
  existing: { id: string; title: string } | null;
  /** What the server read out of the title and caption. All stays editable. */
  detected: Detected | null;
  /** The surah name when one was identified, otherwise null. */
  suggestedTitle: string | null;
};

const NEW_RECITER = "__new__";

export default function AdminClient({
  reciters,
}: {
  reciters: ReciterSummary[];
}) {
  const [mode, setMode] = useState<Mode>("link");

  return (
    <>
      <div className="mb-6 flex gap-1 rounded-xl bg-surface p-1">
        <TabButton active={mode === "link"} onClick={() => setMode("link")}>
          <Link2 size={16} />
          From a link
        </TabButton>
        <TabButton active={mode === "file"} onClick={() => setMode("file")}>
          <Upload size={16} />
          Upload a file
        </TabButton>
      </div>

      {mode === "link" ? (
        <LinkImport reciters={reciters} />
      ) : (
        <FileUpload reciters={reciters} />
      )}
    </>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition ${
        active ? "bg-surface-2 text-text" : "text-muted hover:text-text"
      }`}
    >
      {children}
    </button>
  );
}

// --------------------------------------------------------------- link import

function LinkImport({ reciters }: { reciters: ReciterSummary[] }) {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [probing, setProbing] = useState(false);
  const [probed, setProbed] = useState<ProbeResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [reciterId, setReciterId] = useState("");
  const [newReciter, setNewReciter] = useState("");
  const [surahNumber, setSurahNumber] = useState("");
  const [ayahStart, setAyahStart] = useState("");
  const [ayahEnd, setAyahEnd] = useState("");
  const [trimSilence, setTrimSilence] = useState(true);
  const [splitOnImport, setSplitOnImport] = useState(false);
  const [importing, setImporting] = useState(false);
  // Once the title is edited by hand, stop rewriting it underneath the user.
  const [titleTouched, setTitleTouched] = useState(false);

  // Keep an untouched title in step with the surah selection. Only the surah
  // name — the ayah range lives in its own field and isn't duplicated here.
  useEffect(() => {
    if (titleTouched || !probed) return;
    setTitle(surahNumber ? SURAH_NAMES[Number(surahNumber) - 1] : "");
  }, [surahNumber, titleTouched, probed]);

  async function onProbe(e: React.FormEvent) {
    e.preventDefault();
    if (!url.trim() || probing) return;

    setProbing(true);
    setError(null);
    setSuccess(null);
    setProbed(null);
    // A fresh link gets a freshly generated title.
    setTitleTouched(false);
    // Splitting is per-recording and costs a transcription pass, so it never
    // carries over to the next link.
    setSplitOnImport(false);

    try {
      const res = await fetch("/api/admin/probe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error ?? "Could not read that link.");
        return;
      }

      setProbed(data);
      // The title is the surah name, or blank — never the video's own title.
      setTitle(data.suggestedTitle ?? "");

      // Prefill whatever the server read out of the title — all still editable.
      const d: Detected | null = data.detected;
      setSurahNumber(d?.surahNumber ? String(d.surahNumber) : "");
      setAyahStart(d?.ayahStart ? String(d.ayahStart) : "");
      setAyahEnd(d?.ayahEnd ? String(d.ayahEnd) : "");

      if (d?.reciterId) {
        // The title named a reciter we already have.
        setReciterId(d.reciterId);
      } else if (d?.reciterName) {
        setReciterId(NEW_RECITER);
        setNewReciter(d.reciterName);
      }
    } catch {
      setError("Network error — is the dev server still running?");
    } finally {
      setProbing(false);
    }
  }

  async function onImport(e: React.FormEvent) {
    e.preventDefault();
    if (!probed || importing) return;

    setImporting(true);
    setError(null);

    try {
      const res = await fetch("/api/admin/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: probed.sourceUrl,
          title,
          reciterId: reciterId && reciterId !== NEW_RECITER ? reciterId : undefined,
          reciterName: reciterId === NEW_RECITER ? newReciter : undefined,
          surahNumber: surahNumber ? Number(surahNumber) : null,
          surahName: surahNumber ? SURAH_NAMES[Number(surahNumber) - 1] : null,
          ayahStart: ayahStart ? Number(ayahStart) : null,
          ayahEnd: ayahEnd ? Number(ayahEnd) : null,
          thumbnailUrl: probed.thumbnailUrl,
          trimSilence,
          splitOnImport,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error ?? "Import failed.");
        return;
      }

      const trim = data.trim as
        | { applied: boolean; offsetSeconds: number; reason: string | null }
        | null;
      const trimNote = trim?.applied
        ? ` Trimmed ${trim.offsetSeconds.toFixed(1)}s of silence from the start.`
        : "";

      const split = data.split as
        | { applied: true; sections: { surahName: string }[] }
        | { applied: false; reason: string | null }
        | null;

      if (split?.applied) {
        const names = split.sections.map((s) => s.surahName).join(" and ");
        setSuccess(
          `Split into ${split.sections.length} tracks: ${names}.${trimNote}`,
        );
      } else if (split) {
        // Asked for but declined — say so, rather than let it look like the
        // checkbox did nothing.
        setSuccess(
          `Added “${title}” as one track — couldn't split it (${split.reason}).` +
            ` Use Split into separate tracks from the ⋮ menu to do it by hand.${trimNote}`,
        );
      } else {
        setSuccess(`Added “${title}” to your library.${trimNote}`);
      }
      setProbed(null);
      setUrl("");
      setTitle("");
      setSurahNumber("");
      setAyahStart("");
      setAyahEnd("");
      setTitleTouched(false);
      setSplitOnImport(false);
      router.refresh();
    } catch {
      setError("Import failed — the download may have timed out.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="space-y-5">
      <form onSubmit={onProbe} className="flex gap-2">
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="Paste a YouTube, TikTok or Instagram link"
          inputMode="url"
          className="min-w-0 flex-1 rounded-xl border border-border bg-surface px-4 py-3 text-sm placeholder:text-muted focus:border-accent focus:outline-none"
        />
        <button
          type="submit"
          disabled={probing || !url.trim()}
          className="flex shrink-0 items-center gap-2 rounded-xl bg-surface-2 px-4 py-3 text-sm font-medium transition hover:bg-surface-2/70 disabled:opacity-40"
        >
          {probing && <Loader2 size={16} className="animate-spin" />}
          {probing ? "Reading…" : "Fetch"}
        </button>
      </form>

      {error && <Banner tone="error">{error}</Banner>}
      {success && <Banner tone="success">{success}</Banner>}

      {probed && (
        <form
          onSubmit={onImport}
          className="space-y-4 rounded-2xl border border-border bg-surface p-4"
        >
          <div className="flex gap-3">
            {probed.thumbnailUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={probed.thumbnailUrl}
                alt=""
                className="h-20 w-20 shrink-0 rounded-lg object-cover"
              />
            )}
            <div className="min-w-0 flex-1 text-sm">
              <p className="text-muted">
                {probed.uploader ?? "Unknown source"}
                {probed.durationSeconds > 0 &&
                  ` · ${formatTime(probed.durationSeconds)}`}
              </p>
              {probed.existing && (
                <p className="mt-1 text-amber-400">
                  Already in your library as “{probed.existing.title}”.
                </p>
              )}
            </div>
          </div>

          <Field label="Title">
            <input
              value={title}
              onChange={(e) => {
                setTitleTouched(true);
                setTitle(e.target.value);
              }}
              className="w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm focus:border-accent focus:outline-none"
            />
          </Field>

          <ReciterField
            reciters={reciters}
            reciterId={reciterId}
            setReciterId={setReciterId}
            newReciter={newReciter}
            setNewReciter={setNewReciter}
            suggestion={probed.uploader}
          />

          {/* Several surahs named means the upload spans more than one, so
              nothing was filled in — picking one silently would mislabel it. */}
          {(probed.detected?.candidates?.length ?? 0) > 1 && (
            <div className="rounded-xl bg-amber-500/10 p-3">
              <p className="text-sm text-amber-300">
                This video looks like it covers{" "}
                {probed.detected!.candidates.length} surahs.
              </p>
              <label className="mt-2 flex cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={splitOnImport}
                  onChange={(e) => setSplitOnImport(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
                />
                <span className="text-xs">
                  Split it into separate tracks
                  <span className="block text-muted">
                    Listens to the recitation to find where each surah starts,
                    then cuts there. Adds a minute or so to the import — every
                    other field below is worked out per piece.
                  </span>
                </span>
              </label>

              {/* Only one entry is being made, so it needs to say which surah
                  it's for. Irrelevant once the recording is being split up. */}
              {!splitOnImport && (
                <>
                  <p className="mt-2.5 text-xs text-muted">
                    Or pick the one this entry is for — its ayah range fills in
                    too. The entry still holds the whole recording.
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {probed.detected!.candidates.map((c) => (
                      <button
                        key={c.number}
                        type="button"
                        onClick={() => {
                          setSurahNumber(String(c.number));
                          setAyahStart(c.ayahStart ? String(c.ayahStart) : "");
                          setAyahEnd(c.ayahEnd ? String(c.ayahEnd) : "");
                        }}
                        className={`rounded-lg px-3 py-1.5 text-sm transition ${
                          surahNumber === String(c.number)
                            ? "bg-accent text-black"
                            : "bg-surface-2 hover:bg-surface-2/70"
                        }`}
                      >
                        {c.number}. {c.name}
                        {c.ayahStart && (
                          <span className="ml-1.5 opacity-70">
                            {c.ayahStart}
                            {c.ayahEnd && c.ayahEnd !== c.ayahStart
                              ? `–${c.ayahEnd}`
                              : ""}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          <SurahField value={surahNumber} onChange={setSurahNumber} />

          <AyahField
            start={ayahStart}
            end={ayahEnd}
            onStart={setAyahStart}
            onEnd={setAyahEnd}
          />

          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg bg-surface-2/50 p-3">
            <input
              type="checkbox"
              checked={trimSilence}
              onChange={(e) => setTrimSilence(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
            />
            <span className="text-sm">
              Skip the silent lead-in
              <span className="block text-xs text-muted">
                Starts playback at the recitation. Silence only — a spoken intro
                isn&apos;t silence, so it stays.
              </span>
            </span>
          </label>

          <button
            type="submit"
            disabled={
              importing ||
              !title.trim() ||
              (!reciterId ||
                (reciterId === NEW_RECITER && !newReciter.trim()))
            }
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-black transition hover:brightness-110 disabled:opacity-40"
          >
            {importing && <Loader2 size={16} className="animate-spin" />}
            {importing ? "Downloading & converting…" : "Add to library"}
          </button>

          {importing && (
            <p className="text-center text-xs text-muted">
              This can take a minute or two for long recitations.
            </p>
          )}
        </form>
      )}
    </div>
  );
}

// --------------------------------------------------------------- file upload

function FileUpload({ reciters }: { reciters: ReciterSummary[] }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [reciterId, setReciterId] = useState("");
  const [newReciter, setNewReciter] = useState("");
  const [surahNumber, setSurahNumber] = useState("");
  const [ayahStart, setAyahStart] = useState("");
  const [ayahEnd, setAyahEnd] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!file || busy) return;

    setBusy(true);
    setError(null);
    setSuccess(null);

    const form = new FormData();
    form.set("file", file);
    form.set("title", title);
    if (reciterId && reciterId !== NEW_RECITER) form.set("reciterId", reciterId);
    if (reciterId === NEW_RECITER) form.set("reciterName", newReciter);
    if (surahNumber) {
      form.set("surahNumber", surahNumber);
      form.set("surahName", SURAH_NAMES[Number(surahNumber) - 1]);
    }
    if (ayahStart) form.set("ayahStart", ayahStart);
    if (ayahEnd) form.set("ayahEnd", ayahEnd);

    try {
      const res = await fetch("/api/admin/upload", { method: "POST", body: form });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error ?? "Upload failed.");
        return;
      }

      setSuccess(`Added “${title}” to your library.`);
      setTitle("");
      setSurahNumber("");
      setAyahStart("");
      setAyahEnd("");
      setFile(null);
      router.refresh();
    } catch {
      setError("Upload failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <Field label="Audio file">
        <input
          type="file"
          accept="audio/*,.mp3,.m4a,.aac,.ogg,.opus,.wav"
          onChange={(e) => {
            const picked = e.target.files?.[0] ?? null;
            setFile(picked);
            // Seed the fields from the filename so there's less to type.
            if (picked && !title) {
              const base = picked.name.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ");

              const d = parseTitle(base);
              if (d.surahNumber) setSurahNumber(String(d.surahNumber));
              if (d.ayahStart) setAyahStart(String(d.ayahStart));
              if (d.ayahEnd) setAyahEnd(String(d.ayahEnd));

              // Title is the surah name, or the filename when there's no surah
              // to name it after.
              setTitle(d.surahName ?? base);

              // A filename is a weak source for a person's name, so it only
              // counts when it resolves to a reciter already in the library.
              const guess = extractReciter({
                title: base,
                knownReciters: reciters,
              });
              if (guess?.existingId) setReciterId(guess.existingId);
            }
          }}
          className="w-full rounded-lg border border-border bg-surface px-3 py-2.5 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-surface-2 file:px-3 file:py-1.5 file:text-sm file:text-text"
        />
      </Field>

      <Field label="Title">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Surah Al-Mulk"
          className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm placeholder:text-muted focus:border-accent focus:outline-none"
        />
      </Field>

      <ReciterField
        reciters={reciters}
        reciterId={reciterId}
        setReciterId={setReciterId}
        newReciter={newReciter}
        setNewReciter={setNewReciter}
        suggestion={null}
      />

      <SurahField value={surahNumber} onChange={setSurahNumber} />

      <AyahField
        start={ayahStart}
        end={ayahEnd}
        onStart={setAyahStart}
        onEnd={setAyahEnd}
      />

      {error && <Banner tone="error">{error}</Banner>}
      {success && <Banner tone="success">{success}</Banner>}

      <button
        type="submit"
        disabled={
          busy ||
          !file ||
          !title.trim() ||
          !reciterId ||
          (reciterId === NEW_RECITER && !newReciter.trim())
        }
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-black transition hover:brightness-110 disabled:opacity-40"
      >
        {busy && <Loader2 size={16} className="animate-spin" />}
        {busy ? "Uploading…" : "Add to library"}
      </button>
    </form>
  );
}

// -------------------------------------------------------------- shared bits

/**
 * Reciter picker with an inline "new reciter" escape hatch. Stays local to the
 * import flow — the edit dialog only reassigns among reciters you already have.
 */
function ReciterField({
  reciters,
  reciterId,
  setReciterId,
  newReciter,
  setNewReciter,
  suggestion,
}: {
  reciters: ReciterSummary[];
  reciterId: string;
  setReciterId: (v: string) => void;
  newReciter: string;
  setNewReciter: (v: string) => void;
  suggestion: string | null;
}) {
  return (
    <Field label="Reciter">
      <select
        value={reciterId}
        onChange={(e) => {
          setReciterId(e.target.value);
          // Offer the channel name as a starting point for a new reciter.
          if (e.target.value === NEW_RECITER && suggestion && !newReciter) {
            setNewReciter(suggestion);
          }
        }}
        className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm focus:border-accent focus:outline-none"
      >
        <option value="">Select a reciter…</option>
        {reciters.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
        <option value={NEW_RECITER}>＋ New reciter…</option>
      </select>

      {reciterId === NEW_RECITER && (
        <input
          value={newReciter}
          onChange={(e) => setNewReciter(e.target.value)}
          placeholder="Reciter name"
          autoFocus
          className="mt-2 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm placeholder:text-muted focus:border-accent focus:outline-none"
        />
      )}
    </Field>
  );
}

function Banner({
  tone,
  children,
}: {
  tone: "error" | "success";
  children: React.ReactNode;
}) {
  return (
    <p
      role="status"
      className={`rounded-xl px-4 py-3 text-sm ${
        tone === "error"
          ? "bg-red-500/10 text-red-400"
          : "bg-accent/10 text-accent"
      }`}
    >
      {children}
    </p>
  );
}
