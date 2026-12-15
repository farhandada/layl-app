import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import BackButton from "@/components/back-button";
import FeedbackList from "@/components/feedback-list";
import MyFeedback from "@/components/my-feedback";
import { currentAccount } from "@/lib/account";
import { myFeedback } from "@/lib/my-feedback";
import { listFeedback } from "@/lib/testers";
import { dateKeyIn, TIME_ZONE_COOKIE } from "@/lib/time-zone";

export const dynamic = "force-dynamic";
export const metadata = { title: "Feedback · Layl" };

/**
 * What testers have written from Home's Feedback button, on a screen of its
 * own behind Settings → Feedback (the owner's pick, 1 of three mock-ups, Nov
 * 30 2026: "isolate the feedback … not in the testers section"). It sat at the
 * foot of Settings → Testers until then, under the Testers code. It is not
 * behind that code: the code guards the list of people and their invites,
 * and a note is something they chose to send the owner.
 *
 * A tester at this address finds Your feedback instead: what they sent and
 * where each stands (the owner's pick 6 of mockups/feedback-flow, Dec 15
 * 2026), opened from the composer's Yours, Settings, or the notification
 * that says one is done. One address for both, so that link works for either.
 */
export default async function FeedbackPage() {
  const account = await currentAccount();
  if (account.accountId === "-") notFound();
  const isOwner = account.role === "admin";
  // The phone's zone, so the date the server draws is the one the phone
  // hydrates: left to each, the VM's UTC and the phone's Chicago gave two
  // different days after 6pm (bug dive, Dec 1 2026).
  const raw = (await cookies()).get(TIME_ZONE_COOKIE)?.value;
  const timeZone = raw && dateKeyIn(raw) ? decodeURIComponent(raw) : "UTC";
  return (
    <div data-page className="page-push mx-auto max-w-2xl px-4 pt-1 pb-10 md:px-8 md:pt-10">
      <BackButton fallback="/account/settings" />
      <h1 className="mt-1 mb-3 text-3xl font-bold tracking-tight">{isOwner ? "Feedback" : "Your feedback"}</h1>
      {isOwner ? (
        <FeedbackList notes={await listFeedback()} timeZone={timeZone} />
      ) : (
        <MyFeedback notes={await myFeedback(account.accountId)} timeZone={timeZone} />
      )}
    </div>
  );
}
