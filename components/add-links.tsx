"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Link2, Music2, Upload } from "lucide-react";
import TrackArt from "@/components/track-art";
import { usePlayer } from "@/components/player-provider";
import { useToast } from "@/components/toast-provider";
import { trackDisplayTitle, type PlayerTrack } from "@/lib/types";
import { FILE_ACCEPT, fileSize, MAX_NOTE_LENGTH, TESTER_MAX_FILE_BYTES } from "@/lib/link-read";
import type { MyLink } from "@/lib/link-requests";

/**
 * A tester's Add tab: paste a link, send it, and see what became of each
 * (the owner's pick, Dec 8 2026 — option 2 of three in mockups/add: "field
 * first, then your links").
 *
 * It was a card saying adding was coming (add-soon). The owner's shape for
 * opening it to a hundred new people at once: the link comes to them, their
 * Mac imports it, and the sender is told. So this screen sends an address
 * and nothing else — no file, no reciter, no surah — and the list under the
 * field is the answer, for people with notifications off as much as on.
 *
 * The three steps show only until the first link is sent; after that the
 * list has their place, since explaining a thing to someone who has just
 * done it is noise.
 *
 * Nothing here promises when. The Mac takes one import at a time.
 *
 * A file of their own goes the same way (the owner, the same day: "let
 * testers have it"): the owner's two words for it, "Upload a file", under
 * Send. The phone puts it straight into storage with its progress shown
 * and it waits in the same list. The one thing asked is who is reciting,
 * and only as a word to the owner, who names the reciter.
 */
export default function AddLinks({ initial }: { initial: MyLink[] }) {
  const [links, setLinks] = useState(initial);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState("");
  const [fileError, setFileError] = useState<string | null>(null);
  // Null when nothing is on its way; else how much of the file has gone, 0 to 1.
  const [progress, setProgress] = useState<number | null>(null);
  const toast = useToast();

  // What a link became changes while the app is away: asked again on
  // coming back to it, never on a timer. Opening the tab reads it fresh.
  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/link-requests", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { links?: MyLink[] };
      if (data.links) setLinks(data.links);
    } catch {
      /* offline: what is on screen stays */
    }
  }, []);
  // Only while something is still waiting: a list that is all Added or
  // Not added has nothing left to change, and every ask wakes the database
  // (lib/db-activity.ts), which a hundred people coming back to the app
  // would otherwise do for nothing.
  const waiting = links.some((l) => l.state === "sent");
  useEffect(() => {
    if (!waiting) return;
    const onShow = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [refresh, waiting]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (sending || !text.trim()) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/link-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const data = (await res.json().catch(() => null)) as { links?: MyLink[]; note?: string | null; error?: string } | null;
      if (!res.ok || !data?.links) {
        setError(data?.error ?? "Couldn't send. Try again.");
        return;
      }
      setLinks(data.links);
      setText("");
      toast(data.note ?? "Sent");
    } catch {
      // The field keeps what was typed: nothing is lost to a dropped signal.
      setError("No connection. Try again.");
    } finally {
      setSending(false);
    }
  }

  function pick(chosen: File | undefined) {
    if (!chosen) return;
    setFileError(null);
    setNote("");
    // Said before a byte is sent: the server says it again.
    if (chosen.size > TESTER_MAX_FILE_BYTES) {
      setFile(null);
      setFileError(`Files up to ${fileSize(TESTER_MAX_FILE_BYTES)}`);
      return;
    }
    setFile(chosen);
  }

  async function sendFile() {
    if (!file || progress !== null) return;
    setProgress(0);
    setFileError(null);
    const ask = async (body: object) => {
      const res = await fetch("/api/link-requests/file", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => null)) as
        | { key?: string; url?: string; contentType?: string; links?: MyLink[]; error?: string }
        | null;
      if (!res.ok || !data) throw new Refused(data?.error ?? "Couldn't send. Try again.");
      return data;
    };
    try {
      const signed = await ask({ step: "sign", name: file.name, size: file.size });
      await putFile(signed.url!, file, signed.contentType!, setProgress);
      const done = await ask({ step: "done", key: signed.key, name: file.name, note });
      if (done.links) setLinks(done.links);
      setFile(null);
      setNote("");
      toast("Sent");
    } catch (err) {
      // The file stays chosen: trying again is one tap.
      setFileError(err instanceof Refused ? err.message : "No connection. Try again.");
    } finally {
      setProgress(null);
    }
  }

  async function paste() {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip.trim()) {
        setText(clip.trim());
        setError(null);
        return;
      }
    } catch {
      /* refused or unsupported: the keyboard's own Paste does it */
    }
    input.current?.focus();
  }

  const added = links.flatMap((l) => (l.state === "added" && l.track ? [l.track] : []));
  const ready = text.trim().length > 0 && !sending;

  return (
    <div className="mx-auto flex w-full max-w-md flex-col px-5 pt-[calc(1.5rem+env(safe-area-inset-top))] pb-8">
      <h1 className="text-[30px] leading-[1.05] font-black tracking-[-0.03em]">Add a recitation</h1>
      {/* The sites a link may come from, each with its mark (the owner's pick,
          Dec 8 2026: option 2 of mockups/add/logos-board, "a chip for each
          site"; it was one grey line of names). Drawn in the app's white,
          never the brands' colours. Said, not pressed: these are not buttons. */}
      <ul aria-label="Links from" className="mt-3.5 flex gap-2">
        {SITES.map(({ name, mark }) => (
          <li
            key={name}
            className="flex h-[34px] items-center gap-[7px] rounded-full border border-border bg-surface pr-3 pl-2.5 text-[13.5px] font-bold"
          >
            {mark}
            {name}
          </li>
        ))}
      </ul>

      <form onSubmit={send} className="mt-5">
        <div
          className={`flex h-14 items-center gap-2.5 rounded-[14px] border bg-surface pr-1.5 pl-3.5 ${
            error ? "border-red-400/60" : "border-border"
          }`}
        >
          <Link2 size={18} aria-hidden className="shrink-0 text-muted" />
          <input
            ref={input}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (error) setError(null);
            }}
            // A link, not prose: no capital, no correction, the address keys.
            type="text"
            inputMode="url"
            enterKeyHint="send"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="off"
            aria-label="Link"
            aria-invalid={Boolean(error)}
            placeholder="Paste a link"
            // 16px: below it iOS zooms the page when the field takes focus.
            className="h-full min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-muted"
          />
          {text ? (
            <button
              type="button"
              onClick={() => {
                setText("");
                setError(null);
                input.current?.focus();
              }}
              aria-label="Clear"
              className="flex size-11 shrink-0 items-center justify-center text-muted"
            >
              <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          ) : (
            <button
              type="button"
              onClick={paste}
              className="flex h-11 shrink-0 items-center rounded-full bg-surface-2 px-4 text-[14px] font-bold"
            >
              Paste
            </button>
          )}
        </div>
        {/* Kept in the layout when empty, so an error never pushes Send down under a thumb. */}
        <p role="alert" className="mt-1.5 min-h-5 px-1 text-[13px] text-red-400">
          {error}
        </p>
        <button
          type="submit"
          disabled={!ready}
          className={`mt-1 flex h-[52px] w-full items-center justify-center rounded-full text-[16px] font-extrabold transition-colors duration-200 ${
            ready ? "bg-accent text-black active:scale-[0.99]" : "bg-surface-2 text-muted/60"
          }`}
        >
          {sending ? "Sending" : "Send"}
        </button>
      </form>

      <input
        ref={picker}
        type="file"
        accept={FILE_ACCEPT}
        hidden
        onChange={(e) => {
          pick(e.target.files?.[0]);
          // So choosing the same file again after a refusal still fires.
          e.target.value = "";
        }}
      />
      {file ? (
        <div className="mt-3 rounded-[14px] border border-border bg-surface p-3.5">
          <div className="flex items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-surface-2">
              <Music2 size={16} aria-hidden className="text-muted" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14.5px] font-bold">{file.name}</span>
              <span className="mt-px block text-[12.5px] text-muted">{fileSize(file.size)}</span>
            </span>
            {progress === null && (
              <button
                type="button"
                onClick={() => {
                  setFile(null);
                  setFileError(null);
                }}
                aria-label="Remove file"
                className="flex size-11 shrink-0 items-center justify-center text-muted"
              >
                <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
            )}
          </div>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value.slice(0, MAX_NOTE_LENGTH))}
            disabled={progress !== null}
            type="text"
            autoComplete="off"
            autoCorrect="off"
            enterKeyHint="done"
            aria-label="Reciter"
            placeholder="Reciter"
            className="mt-3 h-12 w-full rounded-xl bg-surface-2 px-3.5 text-[16px] outline-none placeholder:text-muted disabled:opacity-60"
          />
          <button
            type="button"
            onClick={sendFile}
            disabled={progress !== null}
            className="relative mt-2.5 flex h-[52px] w-full items-center justify-center overflow-hidden rounded-full bg-accent text-[16px] font-extrabold text-black active:scale-[0.99] disabled:bg-surface-2 disabled:text-foreground"
          >
            {progress !== null && (
              <span
                aria-hidden
                className="absolute inset-y-0 left-0 bg-accent/35 transition-[width] duration-200"
                style={{ width: `${Math.round(progress * 100)}%` }}
              />
            )}
            <span className="relative">{progress === null ? "Send file" : `Sending ${Math.round(progress * 100)}%`}</span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => picker.current?.click()}
          className="mt-3 flex h-[52px] w-full items-center justify-center gap-2 rounded-full border border-border bg-surface text-[15px] font-bold active:scale-[0.99]"
        >
          <Upload size={16} aria-hidden />
          Upload a file
        </button>
      )}
      {fileError && (
        <p role="alert" className="mt-1.5 px-1 text-[13px] text-red-400">
          {fileError}
        </p>
      )}

      {links.length === 0 ? (
        <Steps />
      ) : (
        <section className="mt-7">
          <h2 className="flex items-baseline justify-between text-[13px] font-bold tracking-[0.02em] text-muted">
            Your links <span>{links.length}</span>
          </h2>
          <ul className="mt-1">
            {links.map((link) => (
              <li key={link.id}>
                {link.state === "added" && link.track ? (
                  <AddedRow track={link.track} queue={added} />
                ) : (
                  <div className="flex h-[68px] items-center gap-3">
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-surface-2">
                      {link.file ? (
                        <Music2 size={18} aria-hidden className={link.state === "declined" ? "text-muted/50" : "text-muted"} />
                      ) : (
                        <Link2 size={18} aria-hidden className={link.state === "declined" ? "text-muted/50" : "text-muted"} />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-[15.5px] font-bold ${link.state === "declined" ? "text-muted" : ""}`}>
                        {link.label}
                      </span>
                      <span className="mt-px block truncate text-[13px] text-muted">{link.line}</span>
                    </span>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** A refusal with words of its own, as against a dropped connection. */
class Refused extends Error {}

/**
 * The file itself, straight to storage, with how much has gone. XHR
 * because fetch can't say how much of a body it has sent.
 */
function putFile(url: string, file: File, contentType: string, onProgress: (done: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    // The address was signed for this type; another is refused by the bucket.
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`PUT ${xhr.status}`)));
    xhr.onerror = () => reject(new Error("PUT failed"));
    xhr.send(file);
  });
}

const SITES = [
  {
    name: "YouTube",
    mark: (
      <svg aria-hidden width="18" height="18" viewBox="0 0 24 24">
        <path
          fill="currentColor"
          fillRule="evenodd"
          d="M21.6 7.2a2.5 2.5 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4a2.5 2.5 0 0 0-1.8 1.8C2 8.8 2 12 2 12s0 3.2.4 4.800a2.500 2.500 0 0 0 1.800 1.800C5.800 19 12 19 12 19s6.200 0 7.800-.4a2.500 2.500 0 0 0 1.800-1.800c.4-1.600.4-4.800.4-4.800s0-3.200-.4-4.800ZM10 15V9l5.200 3Z"
        />
      </svg>
    ),
  },
  {
    name: "Instagram",
    mark: (
      <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
        <circle cx="12" cy="12" r="4" />
        <circle cx="17.2" cy="6.8" r="1.1" fill="currentColor" stroke="none" />
      </svg>
    ),
  },
  {
    name: "TikTok",
    mark: (
      <svg aria-hidden width="16" height="16" viewBox="0 0 24 24">
        <path
          fill="currentColor"
          d="M14.5 3h2.700c.2 1.900 1.500 3.500 3.800 3.800v2.800c-1.400 0-2.700-.4-3.800-1.100v6.300a5.700 5.700 0 1 1-5.700-5.700c.3 0 .6 0 .9.100v2.900a2.900 2.900 0 1 0 2.100 2.700Z"
        />
      </svg>
    ),
  },
];

/** A link that is in the library: a recitation row, the whole of it one button. */
function AddedRow({ track, queue }: { track: PlayerTrack; queue: PlayerTrack[] }) {
  const { playQueue, current, isPlaying, toggle, lastPositionOf } = usePlayer();
  const isCurrent = current?.id === track.id;
  const title = trackDisplayTitle(track);
  return (
    <button
      onClick={() =>
        isCurrent
          ? toggle()
          : playQueue(
              queue,
              Math.max(queue.findIndex((t) => t.id === track.id), 0),
              lastPositionOf(track.id) ?? track.resumePositionSeconds ?? 0,
            )
      }
      aria-label={isCurrent && isPlaying ? `Pause ${title}` : `Play ${title}`}
      className="flex h-[68px] w-full items-center gap-3 text-left transition active:opacity-70"
    >
      <TrackArt track={track} small className="size-12 shrink-0 rounded-lg" />
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-[15.5px] font-bold ${isCurrent ? "text-accent" : ""}`}>{title}</span>
        <span className="mt-px block truncate text-[13px] text-muted">
          {track.reciterName} · <span className="font-bold text-accent">Added</span>
        </span>
      </span>
      <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent">
        {isCurrent && isPlaying ? (
          <svg width="13" height="13" viewBox="0 0 24 24">
            <path d="M6 4h4v16H6zM14 4h4v16h-4z" fill="black" />
          </svg>
        ) : (
          <svg width="13" height="13" viewBox="0 0 24 24" className="ml-0.5">
            <path d="M6 3.5l15 8.5-15 8.5z" fill="black" />
          </svg>
        )}
      </span>
    </button>
  );
}

/** How it works, once: shown until the first link is sent. */
function Steps() {
  const ring = "mx-auto mb-2 flex size-[52px] items-center justify-center rounded-full border border-border bg-surface";
  const rule = <span aria-hidden className="mt-[26px] h-0.5 flex-1 rounded-full bg-border" />;
  return (
    <ol className="mt-9 flex items-start justify-between text-center text-[13px] font-bold">
      <li className="w-24">
        <span className={ring}>
          <Link2 size={22} aria-hidden className="text-accent" />
        </span>
        Paste a link
      </li>
      {rule}
      <li className="w-24">
        <span className={ring}>
          <svg aria-hidden width="24" height="22" viewBox="0 0 24 22">
            {[6, 14, 20, 10, 16].map((h, i) => (
              <rect key={i} x={1 + i * 5} y={11 - h / 2} width="3" height={h} rx="1.5" className="fill-accent" />
            ))}
          </svg>
        </span>
        Layl listens
      </li>
      {rule}
      <li className="w-24">
        <span className={ring}>
          <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" className="ml-0.5">
            <path d="M6 3.5l15 8.5-15 8.5z" className="fill-accent" />
          </svg>
        </span>
        Ready to play
      </li>
    </ol>
  );
}
