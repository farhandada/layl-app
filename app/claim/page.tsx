import PublicPage from "@/components/public-page";
import ClaimPublic from "./claim-public";

export const metadata = { title: "Your recitation on Layl" };

/**
 * "Is this yours?" for the people it is for: a reciter, or the channel or
 * masjid that posted a recording, none of whom has an invite. Public in
 * proxy.ts, linked from Support. Reads nothing; the form's one write is
 * app/api/claim.
 */
export default function ClaimPage() {
  return (
    <PublicPage>
      <h1 className="text-[32px] leading-tight font-semibold tracking-[-0.02em] text-text">Your recitation on Layl</h1>
      <div className="-mx-5 mt-2">
        <ClaimPublic />
      </div>
    </PublicPage>
  );
}
