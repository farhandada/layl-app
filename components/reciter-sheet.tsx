"use client";

import { useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Check, Link2, Music2, Plus, Search } from "lucide-react";
import BottomSheet from "@/components/bottom-sheet";
import ReciterAvatar from "@/components/reciter-avatar";
import { cleanReciterName, likelyReciters, MAX_RECITER_NAME, sameReciter } from "@/lib/tester-reciter";

export type ReciterOption = { id: string; name: string; photoUrl: string | null; trackCount: number };
export type ReciterChoice = { reciterId: string } | { reciterName: string };

/**
 * How many reciters the list shows at once: those with the most in the
 * library, or the best matches for what is typed. Five keeps Send clear of
 * Safari's floating toolbar on an iPhone 17 in the Simulator (six put Send
 * half under it, eight lower still). Shorter screens scroll the rows.
 */
const FIRST_ROWS = 5;

/**
 * Who is reciting, asked as a tester sends a link or a file (the owner,
 * Dec 10 2026; pick 1 of mockups/add/flow-board). An existing reciter is a
 * tap in the list; "New reciter" takes a typed one, offering first anyone
 * already in Layl it probably means, since a second profile for one man is
 * the mistake this is most likely to make (lib/tester-reciter.ts).
 *
 * The field is labelled "Reciter", never "name": a field called that gets
 * iOS's contact AutoFill.
 */
export default function ReciterSheet({
  reciters,
  source,
  sendLabel = "Send",
  busy,
  error,
  closeRef,
  onSend,
  onClose,
}: {
  reciters: ReciterOption[];
  /** What is being sent, as the sheet's second line says it. */
  source: { label: string; file: boolean; detail?: string };
  sendLabel?: string;
  busy: boolean;
  /** The server's refusal, said in the sheet so it can be put right there. */
  error: string | null;
  closeRef?: React.RefObject<(() => void) | null>;
  onSend: (choice: ReciterChoice) => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<"pick" | "new">("pick");
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [typedError, setTypedError] = useState<string | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  /** The list's height, kept when the sheet turns to a typed name. */
  const [heldHeight, setHeldHeight] = useState<number | null>(null);

  const rows = useMemo(() => {
    if (query.trim()) return likelyReciters(query, reciters, FIRST_ROWS);
    return [...reciters].sort((a, b) => b.trackCount - a.trackCount || a.name.localeCompare(b.name)).slice(0, FIRST_ROWS);
  }, [query, reciters]);
  const already = useMemo(() => (typed.trim() ? likelyReciters(typed, reciters, 3) : []), [typed, reciters]);

  function addNew() {
    const clean = cleanReciterName(typed);
    if (!clean.ok) {
      setTypedError(clean.error);
      return;
    }
    // Spelled as one already here: that one, never a second profile.
    const same = sameReciter(clean.name, reciters);
    onSend(same ? { reciterId: same.id } : { reciterName: clean.name });
  }

  const header = (
    <div className="px-5 pt-1">
      <h2 className="text-[20px] font-extrabold tracking-[-0.01em]">{mode === "pick" ? "Reciter" : "New reciter"}</h2>
      <p className="mt-0.5 flex min-w-0 items-center gap-2 text-[13.5px] text-muted">
        {source.file ? <Music2 size={15} aria-hidden className="shrink-0" /> : <Link2 size={15} aria-hidden className="shrink-0" />}
        <span className="truncate">{source.label}</span>
        {source.detail && <span className="shrink-0">· {source.detail}</span>}
      </p>
    </div>
  );

  return (
    <BottomSheet title={mode === "pick" ? "Reciter" : "New reciter"} header={header} busy={busy} closeRef={closeRef} onClose={onClose}>
      <div ref={bodyRef} className="px-5 pt-3 pb-3" style={mode === "new" && heldHeight ? { minHeight: heldHeight } : undefined}>
        {mode === "pick" ? (
          <>
            <label className="flex h-12 items-center gap-2.5 rounded-xl bg-surface-2 px-3.5 text-muted">
              <Search size={18} aria-hidden className="shrink-0" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                type="search"
                enterKeyHint="search"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                aria-label="Search reciters"
                placeholder="Search reciters"
                // 16px: below it iOS zooms the page when the field takes focus.
                className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-text outline-none placeholder:text-muted"
              />
            </label>
            {/* The rows scroll and Send stays: the sheet's own height
                (bottom-sheet.tsx) less ~17.5rem for its handle, title,
                search, Send and the home indicator. On a 659pt screen
                (Safari's bars out) Send had gone below the sheet's fold. */}
            <ul
              className="mt-1.5 overflow-y-auto overscroll-contain"
              style={{ maxHeight: "max(7rem, calc(min(80dvh, 100dvh - var(--keyboard-inset, 0px) - 5rem) - 17.5rem))" }}
            >
              {rows.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => setChosen(r.id)}
                    aria-pressed={chosen === r.id}
                    className="flex h-14 w-full items-center gap-3 text-left"
                  >
                    <ReciterAvatar name={r.name} src={r.photoUrl} className="size-10 shrink-0 rounded-full" />
                    <span className="min-w-0 flex-1 truncate text-[15.5px] font-semibold">{r.name}</span>
                    {chosen === r.id && (
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent text-black">
                        <Check size={14} strokeWidth={3.2} aria-hidden />
                      </span>
                    )}
                  </button>
                </li>
              ))}
              <li>
                <button
                  type="button"
                  onClick={() => {
                    // The sheet keeps the list's height and the field takes
                    // focus in this same tap, so the keyboard comes up at
                    // once and the field sits high, above where the keys
                    // will stand. Shrunk to its few rows first, the field
                    // sat under them; tapped there, iOS scrolled the page
                    // behind ~290pt in the Simulator (bottom-sheet.tsx).
                    const height = bodyRef.current?.offsetHeight ?? null;
                    flushSync(() => {
                      setHeldHeight(height);
                      setTyped(query.trim());
                      setTypedError(null);
                      setMode("new");
                    });
                    fieldRef.current?.focus();
                  }}
                  className="flex h-14 w-full items-center gap-3 text-left text-[15.5px] font-bold"
                >
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full border-[1.5px] border-dashed border-[#3a4857] text-muted">
                    <Plus size={18} aria-hidden />
                  </span>
                  New reciter
                </button>
              </li>
            </ul>
            {/* Kept in the layout when empty, so a refusal never moves the button. */}
            <p role="alert" className="mt-1 min-h-5 px-1 text-[13px] text-red-400">
              {error}
            </p>
            <button
              type="button"
              disabled={!chosen || busy}
              onClick={() => chosen && onSend({ reciterId: chosen })}
              className={`mt-1 flex h-[52px] w-full items-center justify-center rounded-full text-[16px] font-extrabold transition-colors duration-200 ${
                chosen && !busy ? "bg-accent text-black active:scale-[0.99]" : "bg-surface-2 text-muted/60"
              }`}
            >
              {busy ? "Sending" : sendLabel}
            </button>
          </>
        ) : (
          <>
            <input
              ref={fieldRef}
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value.slice(0, MAX_RECITER_NAME));
                if (typedError) setTypedError(null);
              }}
              disabled={busy}
              type="text"
              enterKeyHint="done"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="words"
              spellCheck={false}
              aria-label="Reciter"
              placeholder="Reciter"
              className="h-12 w-full rounded-xl border border-border bg-surface-2 px-3.5 text-[16px] outline-none placeholder:text-muted disabled:opacity-60"
            />
            {already.length > 0 && (
              <>
                <p className="mt-4 text-[13px] font-bold tracking-[0.02em] text-muted">Already in Layl</p>
                <ul>
                  {already.map((r) => (
                    <li key={r.id}>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onSend({ reciterId: r.id })}
                        className="flex h-14 w-full items-center gap-3 text-left"
                      >
                        <ReciterAvatar name={r.name} src={r.photoUrl} className="size-10 shrink-0 rounded-full" />
                        <span className="min-w-0 flex-1 truncate text-[15.5px] font-semibold">{r.name}</span>
                        <span className="shrink-0 text-[15px] font-bold text-accent">Use</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <p role="alert" className="mt-1 min-h-5 px-1 text-[13px] text-red-400">
              {typedError ?? error}
            </p>
            <button
              type="button"
              disabled={!typed.trim() || busy}
              onClick={addNew}
              className={`mt-1 flex h-[52px] w-full items-center justify-center rounded-full px-5 text-[16px] font-extrabold transition-colors duration-200 ${
                typed.trim() && !busy
                  ? already.length > 0
                    ? "bg-surface-2 text-text active:scale-[0.99]"
                    : "bg-accent text-black active:scale-[0.99]"
                  : "bg-surface-2 text-muted/60"
              }`}
            >
              <span className="truncate">{busy ? "Sending" : typed.trim() ? `Add “${typed.trim()}”` : "Add"}</span>
            </button>
          </>
        )}
      </div>
    </BottomSheet>
  );
}
