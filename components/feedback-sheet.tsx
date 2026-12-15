"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ChevronRight, Lightbulb, Loader2, Mic, TriangleAlert } from "lucide-react";
import ReciterAvatar from "@/components/reciter-avatar";
import type { ReciterSummary } from "@/lib/types";
import { useToast } from "@/components/toast-provider";
import { FEEDBACK_KINDS, FEEDBACK_LABELS, FEEDBACK_PROMPTS, FEEDBACK_WORDS, type FeedbackKind } from "@/lib/feedback";
import { MAX_MESSAGE_LENGTH } from "@/lib/suggestions";
import { lockScroll } from "@/lib/scroll-lock";
import { sameReciter } from "@/lib/tester-reciter";

/** Each kind's line icon beside its word in the tabs. */
const ICONS: Record<FeedbackKind, typeof Lightbulb> = { problem: TriangleAlert, feature: Lightbulb, reciter: Mic };

/** How long the slide takes, in and out; the close waits it out before unmounting. */
const SLIDE_MS = 420;

/**
 * A tester's note to the owner, who reads it under Settings → Feedback with
 * their name and its kind on it. Opened by Home's Request a reciter and
 * Feedback buttons (components/feedback-button.tsx) and by Account → Send
 * feedback.
 *
 * A full screen that slides up, like a new message in Mail: Cancel, the
 * title and Send along the top, which kind of note it is under them, and the
 * writing below. The owner's pick (Nov 23 2026: "do whatever is best, most
 * intuitive for an actual user") after calling the bottom sheet it replaced
 * "not the best". That sheet stood on the keyboard, and on an iPhone in
 * Safari the browser's own bar and the address pill sit between the two, so
 * a strip of Home showed under it and it looked to float; its Send sat
 * greyed out under the field and Back further down; and which kind of note
 * it was had been chosen on a screen before, so changing it meant going
 * back. Here Send is at the top, where the keyboard never reaches; the three
 * kinds stay on screen, as the owner first asked for them by name ("suggest
 * a feature or suggest a reciter"); and nothing sits at the bottom to be
 * covered.
 *
 * A reciter request has two parts, so it has two fields — who, and a link
 * if there is one — and reciters already in the library appear as the name
 * is typed, one tap from playing. The owner reads them joined, a line each.
 *
 * Nothing about the phone rides along — no screen, no device, no version.
 * /account/privacy tells testers the owner sees their name, their listening
 * and what they write, and this keeps that true. Sent, it closes at once and
 * a toast says so where they were (Dec 15 2026; it said "Sent" in place for
 * 1.6s, under Cancel and the title).
 */
export default function FeedbackSheet({
  onClose,
  startOn = null,
  news = false,
}: {
  onClose: () => void;
  /** An answer to something they sent is waiting: Yours carries the dot. */
  news?: boolean;
  /** Which kind it opens on: Home's Request a reciter opens on a request; Feedback on a suggestion. */
  startOn?: FeedbackKind | null;
}) {
  const [kind, setKind] = useState<FeedbackKind>(startOn ?? FEEDBACK_KINDS[0]);
  const toast = useToast();
  const [shown, setShown] = useState(false);
  const [who, setWho] = useState("");
  const [link, setLink] = useState("");
  const [note, setNote] = useState("");
  const [status, setStatus] = useState<"idle" | "sending">("idle");
  const [error, setError] = useState<string | null>(null);
  const closing = useRef(false);
  const alreadyHere = useAlreadyHere(kind === "reciter" ? who : "");

  useEffect(() => lockScroll(), []);
  // Drawn below the screen first, then moved up a frame later, so it slides.
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    setShown(false);
    window.setTimeout(onClose, SLIDE_MS);
  }, [onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [close]);

  const message = kind === "reciter" ? [who.trim(), link.trim()].filter(Boolean).join("\n") : note.trim();
  const ready = (kind === "reciter" ? who.trim() : note.trim()).length > 0;

  // A reciter with a link goes where Add sends one (lib/link-requests.ts):
  // queued under that reciter, imported, and "Added" under Your links. As a
  // note it was only text the owner had to carry over by hand (the owner's
  // pick 4 of mockups/feedback-flow, Dec 15 2026). Only for a name that is
  // exactly a reciter already here, sent by id: Add asks "new reciter?" before
  // making one, and this has no such question, so "Hassan Sal" with a link
  // would have made a second profile that could post itself. Anything else
  // stays a note, which the owner imports with one tap.
  const exact = kind === "reciter" && link.trim() ? sameReciter(who, alreadyHere) : null;
  const asLink = exact !== null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (status !== "idle" || !ready) return;
    setStatus("sending");
    setError(null);
    const res = await (asLink
      ? fetch("/api/link-requests", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: link.trim(), reciterId: exact?.id }),
        })
      : fetch("/api/feedback", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind, message }),
        })
    ).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { error?: string; note?: string | null } | null;
    if (!res?.ok) {
      setStatus("idle");
      setError(body?.error ?? (res ? "Couldn't send that. Try again." : "No connection. Try again."));
      return;
    }
    // Closed at once, a toast where they were: the way Add to playlist says
    // it (pick 5.1). The "Sent" screen it replaces kept Cancel and the title
    // over it for 1.6s.
    toast(body?.note ?? "Sent");
    close();
  }

  async function paste() {
    const text = await navigator.clipboard?.readText?.().catch(() => "");
    if (text) setLink(text.trim());
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={FEEDBACK_LABELS[kind]}
      className="fixed inset-0 z-[70] flex flex-col bg-surface pt-safe motion-safe:transition-transform motion-safe:ease-[cubic-bezier(0.32,0.72,0,1)]"
      // Not tappable while it is out of place: on the way out it covered the
      // screen for the whole slide, and a tab tapped right after Cancel did
      // nothing (Simulator, Nov 24 2026).
      style={{
        transform: shown ? "translateY(0)" : "translateY(100%)",
        transitionDuration: `${SLIDE_MS}ms`,
        pointerEvents: shown ? undefined : "none",
      }}
    >
      <header className="grid h-14 shrink-0 grid-cols-[5.5rem_1fr_5.5rem] items-center px-2">
        <button type="button" onClick={close} className="min-h-12 px-2 text-left text-[16px] text-text">
          Cancel
        </button>
        <h2 className="truncate text-center text-[16px] font-bold">Feedback</h2>
        <button
          type="submit"
          form="feedback-form"
          disabled={!ready || status === "sending"}
          className="flex min-h-12 items-center justify-end gap-1.5 px-2 text-[16px] font-bold text-accent transition-colors disabled:text-muted/45"
        >
          {status === "sending" && <Loader2 size={15} className="animate-spin" />}
          Send
        </button>
      </header>

      <>
        {/* Three words with their icons and a line under the one chosen
            (the owner's pick 2 of mockups/feedback-flow, Dec 15 2026). It was
            a filled green switch, the loudest thing on the screen, louder
            than Send; Send is now the only green. */}
        <div className="flex shrink-0 items-center border-b border-border pr-2 pl-5">
          <div role="tablist" aria-label="What it's about" className="flex gap-5">
            {FEEDBACK_KINDS.map((k) => {
              const Icon = ICONS[k];
              const on = k === kind;
              return (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => {
                    setKind(k);
                    setError(null);
                  }}
                  className={`flex h-12 items-center gap-1.5 text-[16px] font-semibold transition-colors ${
                    on ? "text-text shadow-[inset_0_-2px_0_var(--color-text)]" : "text-muted"
                  }`}
                >
                  <Icon aria-hidden size={17} strokeWidth={2} />
                  {FEEDBACK_WORDS[k]}
                </button>
              );
            })}
          </div>
          {/* What they've sent and where each stands (app/(app)/account/feedback):
              the owner's pick 6 of mockups/feedback-flow. */}
          <Link
            href="/account/feedback"
            onClick={close}
            className="ml-auto flex h-12 items-center gap-0.5 px-2 text-[15px] font-medium text-muted transition active:opacity-60"
          >
            {news && <span aria-label="New" className="mr-1 size-2 rounded-full bg-accent" />}
            Yours
            <ChevronRight aria-hidden size={16} />
          </Link>
        </div>

        {/* Padded up by the keyboard (components/keyboard-watch.tsx), so the
            writing is never behind it; Send is at the top regardless. */}
        <form
          id="feedback-form"
          onSubmit={submit}
          className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pt-4"
          style={{ paddingBottom: "calc(var(--keyboard-inset, 0px) + 1rem)" }}
        >
          {kind === "reciter" ? (
            <div className="flex flex-col gap-2">
              {/* "Reciter", never "name": iOS offers AutoFill Contact over
                  the keyboard for a field it thinks asks for one (lib/feedback.ts). */}
              <label htmlFor="feedback-who" className="text-[13px] font-semibold text-muted">
                Reciter
              </label>
              <input
                id="feedback-who"
                value={who}
                onChange={(e) => setWho(e.target.value)}
                maxLength={120}
                ref={focusInPlace}
                autoComplete="off"
                autoCorrect="off"
                placeholder="e.g. Islam Sobhi"
                className="h-[52px] rounded-2xl border border-border bg-surface-2 px-4 text-[16px] placeholder:text-muted focus:border-accent focus:outline-none"
              />
              <label htmlFor="feedback-link" className="mt-3 text-[13px] font-semibold text-muted">
                Link <span className="font-normal">(optional)</span>
              </label>
              <div className="flex gap-2">
                <input
                  id="feedback-link"
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  maxLength={MAX_MESSAGE_LENGTH - 130}
                  inputMode="url"
                  autoComplete="off"
                  autoCapitalize="off"
                  autoCorrect="off"
                  placeholder="YouTube, Instagram or TikTok"
                  className="h-[52px] min-w-0 flex-1 rounded-2xl border border-border bg-surface-2 px-4 text-[16px] placeholder:text-muted focus:border-accent focus:outline-none"
                />
                <button
                  type="button"
                  onClick={paste}
                  className="h-[52px] shrink-0 rounded-2xl bg-surface-2 px-4 text-sm font-semibold transition active:scale-95"
                >
                  Paste
                </button>
              </div>
              {alreadyHere.length > 0 && (
                <div className="mt-4">
                  <p className="pb-1 text-[13px] font-semibold text-muted">Already in Layl</p>
                  {alreadyHere.map((r) => (
                    <Link
                      key={r.id}
                      href={`/reciter/${r.id}`}
                      onClick={close}
                      className="flex min-h-16 items-center gap-3 rounded-xl transition active:bg-surface-2"
                    >
                      <ReciterAvatar name={r.name} src={r.photoUrl} className="size-11 shrink-0 rounded-full" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-semibold">{r.name}</span>
                        <span className="block text-xs text-muted">
                          {r.trackCount} {r.trackCount === 1 ? "recitation" : "recitations"}
                        </span>
                      </span>
                      <span className="flex items-center gap-0.5 text-sm font-semibold text-muted">
                        Open
                        <ChevronRight size={16} />
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <textarea
              key={kind}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={MAX_MESSAGE_LENGTH}
              ref={focusInPlace}
              aria-label={FEEDBACK_LABELS[kind]}
              placeholder={FEEDBACK_PROMPTS[kind]}
              name="feedback-note"
              autoComplete="off"
              // 16px or more, or iOS zooms the page when the field takes focus.
              className="min-h-40 flex-1 resize-none bg-transparent text-[18px] leading-relaxed placeholder:text-muted focus:outline-none"
            />
          )}
          {error && (
            <p role="status" className="mt-3 text-sm text-red-400">
              {error}
            </p>
          )}
        </form>
      </>
    </div>,
    document.body,
  );
}

/**
 * Focus without scrolling to it. The field takes focus as the screen mounts,
 * while it is still below the bottom edge starting its slide, and a plain
 * `autoFocus` made Safari pan the whole page down to where the field was
 * then: the screen arrived with its header and fields scrolled off the top
 * (seen in the Simulator, Nov 23 2026). A ref callback runs inside the tap
 * that opened it, so iOS still raises the keyboard.
 */
function focusInPlace(el: HTMLInputElement | HTMLTextAreaElement | null) {
  el?.focus({ preventScroll: true });
}

/**
 * Reciters already in the library that what's being typed names, so a
 * tester asking for Mishary finds him one tap away instead of waiting on a
 * request for someone they can already play. Only for something the shape
 * of a name: a sentence would match nobody anyway (every word has to land,
 * lib/search-match.ts), and asking costs a search. Asked of /api/search, the
 * screen's own matcher, so the two never disagree.
 */
function useAlreadyHere(text: string): ReciterSummary[] {
  const line = (text.split("\n")[0] ?? "").replace(/https?:\/\/\S+/g, "").trim();
  const query = line.length >= 3 && line.length <= 40 ? line : "";
  const [found, setFound] = useState<{ query: string; reciters: ReciterSummary[] }>({ query: "", reciters: [] });
  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(query)}`, { signal: controller.signal })
        .then((res) => (res.ok ? res.json() : null))
        .then((body: { reciters?: ReciterSummary[] } | null) => {
          if (body) setFound({ query, reciters: (body.reciters ?? []).slice(0, 2) });
        })
        .catch(() => {});
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);
  // What was found for what is typed now, never for what was typed before.
  return query && found.query === query ? found.reciters : [];
}
