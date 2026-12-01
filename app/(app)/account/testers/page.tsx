import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import BackButton from "@/components/back-button";
import TestersClient from "@/components/testers-client";
import TestersLock from "@/components/testers-lock";
import { TESTERS_UNLOCK_COOKIE, testersUnlocked } from "@/lib/auth";
import { currentAccount } from "@/lib/account";
import { listTesters } from "@/lib/testers";

export const dynamic = "force-dynamic";
export const metadata = { title: "Testers · Layl" };

/**
 * The owner's list of testers. A tester reaching this address finds nothing.
 * What they write is on Settings → Feedback since Nov 30 2026, not here.
 */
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
  const testers = await listTesters();
  return (
    <div data-page className="page-push mx-auto max-w-2xl px-4 pt-1 pb-10 md:px-8 md:pt-10">
      <BackButton fallback="/account/settings" />
      <h1 className="mt-2 mb-6 text-2xl font-bold tracking-tight">Testers</h1>
      <TestersClient testers={testers} />
    </div>
  );
}
