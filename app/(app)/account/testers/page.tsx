import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import BackButton from "@/components/back-button";
import TestersClient from "@/components/testers-client";
import TestersLock from "@/components/testers-lock";
import { TESTERS_UNLOCK_COOKIE, testersUnlocked } from "@/lib/auth";
import { currentAccount } from "@/lib/account";
import { FEEDBACK_LABELS } from "@/lib/feedback";
import { listFeedback, listTesters } from "@/lib/testers";

export const dynamic = "force-dynamic";
export const metadata = { title: "Testers · Layl" };

/** The owner's list of testers. A tester reaching this address finds nothing. */
export default async function TestersPage() {
  if ((await currentAccount()).role !== "admin") notFound();
  // The code first (lib/auth.ts): nothing below is read until it's given.
  if (!(await testersUnlocked((await cookies()).get(TESTERS_UNLOCK_COOKIE)?.value))) {
    return (
      <div data-page className="page-push mx-auto max-w-2xl px-4 pt-1 md:px-8 md:pt-10">
        <BackButton fallback="/account/settings" />
        <TestersLock />
      </div>
    );
  }
  const [testers, feedback] = await Promise.all([listTesters(), listFeedback()]);
  return (
    <div data-page className="page-push mx-auto max-w-2xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback="/account/settings" />
      <h1 className="mt-2 mb-6 text-2xl font-bold tracking-tight">Testers</h1>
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
