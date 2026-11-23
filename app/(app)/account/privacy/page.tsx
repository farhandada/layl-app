import BackButton from "@/components/back-button";
import DeleteMyData from "@/components/delete-my-data";
import PrivacyPolicy from "@/components/privacy-policy";
import { currentAccount } from "@/lib/account";

export const dynamic = "force-dynamic";
export const metadata = { title: "Privacy · Layl" };

/**
 * Settings → Privacy: the privacy policy (components/privacy-policy.tsx, the
 * same text as the public /privacy), and a tester's way to take it all back.
 *
 * It was three short lists until Nov 22 2026 — what the owner sees, what is
 * kept for you, what is never collected — asked for ahead of the first
 * testers ("it should be clear I don't collect any data except how much they
 * listen"). The policy says all three and more, in the form the App Store
 * asks for.
 *
 * Only a tester gets the button, since the owner's account can't be deleted.
 */
export default async function PrivacyPage() {
  const { role } = await currentAccount();
  return (
    <div data-page className="page-push mx-auto max-w-2xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback="/account/settings" />
      <PrivacyPolicy />

      {role !== "admin" && (
        <div className="mt-10 mb-6 flex justify-center">
          <DeleteMyData className="min-h-12 rounded-full border border-red-400/40 px-10 text-sm font-semibold text-red-400 transition active:scale-[0.98]" />
        </div>
      )}
    </div>
  );
}
