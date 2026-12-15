"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Lightbulb, Mic, TriangleAlert } from "lucide-react";
import { feedbackStateWord, type FeedbackKind } from "@/lib/feedback";
import type { MyNote } from "@/lib/my-feedback";

const ICONS: Record<FeedbackKind, typeof Lightbulb> = { problem: TriangleAlert, feature: Lightbulb, reciter: Mic };

/**
 * Your feedback: what a tester sent and where each stands, with the owner's
 * line back under it (the owner's pick 6 of mockups/feedback-flow, Dec 15
 * 2026). A note answered since they last looked keeps a dot for this visit;
 * being here is what makes it seen, asked for once the screen is on it.
 */
export default function MyFeedback({ notes, timeZone }: { notes: MyNote[]; timeZone: string }) {
  const anyNews = notes.some((n) => n.news);
  const router = useRouter();
  useEffect(() => {
    if (!anyNews) return;
    // Then the kept Home is asked again, or Back would still show the dot.
    fetch("/api/feedback/seen", { method: "POST" })
      .then((res) => res.ok && router.refresh())
      .catch(() => {});
  }, [anyNews, router]);

  if (notes.length === 0) return <p className="py-8 text-sm text-muted">Nothing sent yet</p>;
  return (
    <ul className="divide-y divide-border/60">
      {notes.map((n) => {
        const Icon = n.kind ? ICONS[n.kind] : Lightbulb;
        const word = feedbackStateWord(n);
        return (
          <li key={n.id} className="flex gap-3 py-3.5">
            <Icon aria-hidden size={20} className="mt-0.5 shrink-0 text-muted" />
            <div className="min-w-0 flex-1">
              <p className="text-[15px] leading-relaxed break-words whitespace-pre-wrap">{n.message}</p>
              <p className="mt-1 flex items-center gap-1.5 text-[13px] text-muted">
                {n.news && <span aria-label="New" className="size-2 shrink-0 rounded-full bg-accent" />}
                <span className={n.status === "done" ? "font-semibold text-accent" : n.status ? "font-semibold text-text" : ""}>
                  {word}
                </span>
                · {formatDay(n.createdAt, timeZone)}
              </p>
              {n.reply && (
                <p className="mt-2 border-l-2 border-border pl-2.5 text-[14px] text-text/85">{n.reply}</p>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function formatDay(iso: string, timeZone: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone });
}
