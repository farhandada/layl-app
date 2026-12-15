"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import BottomSheet from "@/components/bottom-sheet";
import PrefetchLink from "@/components/prefetch-link";
import { useToast } from "@/components/toast-provider";
import {
  FEEDBACK_WORDS,
  feedbackStateWord,
  MAX_REPLY_LENGTH,
  type FeedbackStatus,
} from "@/lib/feedback";
import type { FeedbackRow } from "@/lib/testers";

type Filter = "all" | "open" | "done";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "open", label: "Open" },
  { key: "done", label: "Done" },
];

/**
 * Settings → Feedback's list (app/(app)/account/feedback), newest first.
 *
 * The owner's pick 7 of mockups/feedback-flow (Dec 15 2026): a note not yet
 * opened is white with a dot, one opened is grey; each says where it stands;
 * a tap opens it to set that and, if wanted, a line back, which the tester
 * reads under Your feedback. Open / Done replace the kind chips: what is
 * left to do is the question here, and the kind is on every row. A reciter
 * asked for with a link has Import, the owner's Add opened on that link
 * (`/admin?url=`), for notes sent before the composer sent links to Add.
 */
export default function FeedbackList({ notes: initial, timeZone }: { notes: FeedbackRow[]; timeZone: string }) {
  const [notes, setNotes] = useState(initial);
  const [filter, setFilter] = useState<Filter>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const router = useRouter();
  const shown = notes.filter((n) =>
    filter === "all" ? true : filter === "done" ? n.status === "done" : n.status !== "done",
  );
  const opened = notes.find((n) => n.id === openId) ?? null;

  const patch = (id: string, change: Partial<FeedbackRow>) =>
    setNotes((all) => all.map((n) => (n.id === id ? { ...n, ...change } : n)));

  function open(note: FeedbackRow) {
    setOpenId(note.id);
    if (note.unread) {
      patch(note.id, { unread: false });
      // Read on the tap, never by the page: Settings prefetches this screen.
      // Then the kept Settings is asked again, or Back would still count it.
      fetch(`/api/admin/feedback/${note.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ read: true }),
      })
        .then((res) => res.ok && router.refresh())
        .catch(() => {});
    }
  }

  return (
    <>
      {/* 34px chips inside 48px targets. */}
      <div className="-mx-1 flex gap-1 overflow-x-auto [scrollbar-width:none]">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            aria-pressed={filter === f.key}
            onClick={() => setFilter(f.key)}
            className="flex h-12 shrink-0 items-center px-1 transition active:scale-95"
          >
            <span
              className={`flex h-[34px] items-center rounded-full px-3.5 text-sm ${
                filter === f.key ? "bg-text font-semibold text-bg" : "bg-surface-2 text-text"
              }`}
            >
              {f.label}
            </span>
          </button>
        ))}
      </div>

      {/* Each filter's list fades in over the last (the motion walk caught
          "None" appearing in one frame); the picker's own fade. */}
      <div key={filter} className="picture-in">
        {shown.length === 0 ? (
          <p className="py-8 text-sm text-muted">{notes.length === 0 ? "No feedback yet" : "None"}</p>
        ) : (
          <ul className="mt-1 divide-y divide-border/60">
            {shown.map((n) => {
              const link = n.kind === "reciter" ? linkIn(n.message) : null;
              return (
                <li key={n.id} className="flex gap-3 py-3.5">
                  <span
                    aria-label={n.unread ? "Not opened" : undefined}
                    className={`mt-[7px] size-2 shrink-0 rounded-full ${n.unread ? "bg-accent" : ""}`}
                  />
                  <div className="min-w-0 flex-1">
                    <button type="button" onClick={() => open(n)} className="block w-full text-left">
                      <span className="block truncate text-xs text-muted">
                        {n.fromName} · {formatWhen(n.createdAt, timeZone)}
                        {n.kind && ` · ${FEEDBACK_WORDS[n.kind]}`}
                      </span>
                      <span
                        className={`mt-1 block text-[15px] leading-relaxed break-words whitespace-pre-wrap ${
                          n.unread ? "font-semibold text-text" : "text-text/80"
                        }`}
                      >
                        {n.message}
                      </span>
                      {(n.status || n.reply) && (
                        <span className={`mt-1 block text-[13px] ${n.status === "done" ? "text-accent" : "text-muted"}`}>
                          {feedbackStateWord({ kind: n.kind, status: n.status, read: true })}
                          {n.reply && <span className="text-muted"> · “{n.reply}”</span>}
                        </span>
                      )}
                    </button>
                    {link && n.status !== "done" && (
                      <PrefetchLink
                        href={`/admin?url=${encodeURIComponent(link)}`}
                        className="mt-1 flex h-12 w-fit items-center transition active:scale-95"
                      >
                        <span className="flex h-[34px] items-center rounded-full bg-surface-2 px-3.5 text-sm font-semibold">
                          Import
                        </span>
                      </PrefetchLink>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {opened && (
        <NoteSheet
          key={opened.id}
          note={opened}
          timeZone={timeZone}
          onSaved={(change) => patch(opened.id, change)}
          onClose={() => setOpenId(null)}
        />
      )}
    </>
  );
}

const CHOICES: { status: FeedbackStatus | null; label: string }[] = [
  { status: null, label: "Seen" },
  { status: "looking", label: "Looking into it" },
  { status: "done", label: "Done" },
];

/** One note opened: where it stands and a line back. Done tells the tester. */
function NoteSheet({
  note,
  timeZone,
  onSaved,
  onClose,
}: {
  note: FeedbackRow;
  timeZone: string;
  onSaved: (change: Partial<FeedbackRow>) => void;
  onClose: () => void;
}) {
  const [status, setStatus] = useState<FeedbackStatus | null>(note.status);
  const [reply, setReply] = useState(note.reply ?? "");
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const closeSheet = useRef<(() => void) | null>(null);
  const dirty = status !== note.status || reply.trim() !== (note.reply ?? "");

  async function save() {
    if (saving) return;
    setSaving(true);
    const res = await fetch(`/api/admin/feedback/${note.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status, reply: reply.trim() }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      toast("Couldn't save. Try again.");
      return;
    }
    onSaved({ status, reply: reply.trim() || null, unread: false });
    toast(status === "done" && note.status !== "done" ? `${doneWord(note)}, ${note.fromName} is told` : "Saved");
    // Released first: a busy sheet has no slide to give (use-swipe-to-close.ts).
    setTimeout(() => closeSheet.current?.(), 0);
  }

  return (
    <BottomSheet title="Feedback" onClose={onClose} busy={saving} closeRef={closeSheet}>
        <div className="px-5 pb-4">
          <p className="text-xs text-muted">
            {note.fromName} · {formatWhen(note.createdAt, timeZone)}
            {note.kind && ` · ${FEEDBACK_WORDS[note.kind]}`}
          </p>
          <p className="mt-1.5 max-h-48 overflow-y-auto text-[17px] leading-relaxed font-semibold break-words whitespace-pre-wrap">
            {note.message}
          </p>
          <p className="mt-5 text-[13px] font-semibold text-muted">Where it stands</p>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {CHOICES.map((c) => (
              <button
                key={c.label}
                type="button"
                aria-pressed={status === c.status}
                onClick={() => setStatus(c.status)}
                className={`h-12 rounded-xl px-1 text-[14px] font-semibold transition active:scale-95 ${
                  status === c.status ? "bg-text text-bg" : "bg-surface-2"
                }`}
              >
                {c.status === "done" ? doneWord(note) : c.label}
              </button>
            ))}
          </div>
          <label htmlFor="feedback-reply" className="mt-5 block text-[13px] font-semibold text-muted">
            Reply
          </label>
          <input
            id="feedback-reply"
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            maxLength={MAX_REPLY_LENGTH}
            autoComplete="off"
            placeholder="Optional"
            className="mt-2 h-[52px] w-full rounded-2xl border border-border bg-surface-2 px-4 text-[16px] placeholder:text-muted focus:border-accent focus:outline-none"
          />
          <button
            type="button"
            disabled={!dirty || saving}
            onClick={save}
            className="mt-4 h-[52px] w-full rounded-full bg-accent text-[16px] font-bold text-black transition active:scale-[0.98] disabled:bg-surface-2 disabled:text-muted"
          >
            Save
          </button>
        </div>
    </BottomSheet>
  );
}

function doneWord(note: FeedbackRow): string {
  return note.kind === "reciter" ? "Added" : "Done";
}

/** The link a reciter request carries on its second line, if any. */
function linkIn(message: string): string | null {
  return message.match(/https?:\/\/\S+/)?.[0] ?? null;
}

/** "Today 9:14 pm", "Mon 11:40 am" within the week, else "12 Dec". */
function formatWhen(iso: string, timeZone: string): string {
  const at = new Date(iso);
  const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone });
  const time = at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone }).toLowerCase();
  if (day(at) === day(new Date())) return `Today ${time}`;
  if (Date.now() - at.getTime() < 6 * 24 * 3600 * 1000) {
    return `${at.toLocaleDateString("en-US", { weekday: "short", timeZone })} ${time}`;
  }
  return at.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone });
}
