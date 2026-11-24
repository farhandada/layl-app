import { notFound } from "next/navigation";
import BackButton from "@/components/back-button";
import TestersClient from "@/components/testers-client";
import { currentAccount } from "@/lib/account";
import { FEEDBACK_LABELS } from "@/lib/feedback";
import { listFeedback, listTesters, rankTestersByListening } from "@/lib/testers";

export const dynamic = "force-dynamic";
export const metadata = { title: "Testers · Layl" };

/** The owner's list of testers. A tester reaching this address finds nothing. */
export default async function TestersPage() {
  if ((await currentAccount()).role !== "admin") notFound();
  const [testers, feedback, ranking] = await Promise.all([
    listTesters(),
    listFeedback(),
    rankTestersByListening(),
  ]);
  return (
    <div data-page className="page-push mx-auto max-w-2xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback="/account/settings" />
      <h1 className="mt-2 mb-6 text-2xl font-bold tracking-tight">Testers</h1>
      {ranking.length > 0 && (
        <section className="mb-8">
          <h2 className="text-base font-semibold">Most listening</h2>
          <p className="mb-2 text-xs text-muted">This week</p>
          <ol className="divide-y divide-border/60 border-y border-border/60">
            {ranking.map((name, i) => (
              <li key={`${i}-${name}`} className="flex min-h-12 items-center gap-3 px-1">
                <span className={`w-6 text-sm font-semibold tabular-nums ${i === 0 ? "text-accent" : "text-muted"}`}>
                  {i + 1}
                </span>
                <span className="truncate text-[15px]">{name}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
      <TestersClient testers={testers} />

      {feedback.length > 0 && (
        <section className="mt-10 mb-10">
          <h2 className="mb-1 text-base font-semibold">Feedback</h2>
          <ul className="divide-y divide-border/60">
            {feedback.map((f) => (
              <li key={f.id} className="py-3">
                <p className="text-xs text-muted">
                  {f.fromName}
                  {f.kind ? ` · ${FEEDBACK_LABELS[f.kind]}` : ""} · {formatWhen(f.createdAt)}
                </p>
                <p className="mt-1 text-[15px] leading-relaxed whitespace-pre-wrap">{f.message}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}
