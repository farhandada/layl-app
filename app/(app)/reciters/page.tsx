import BackButton from "@/components/back-button";
import RecitersBrowser from "@/components/reciters-browser";
import { getFollowedReciterIds, getReciters } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reciters · Layl" };

export default async function RecitersPage() {
  const [reciters, followed] = await Promise.all([getReciters({ withRecitations: true }), getFollowedReciterIds()]);

  return (
    // A pushed page with a way back, like a reciter's: it is reached from
    // "See all" on Home and in Library, and from the home-screen app there was
    // no way off it but the tab bar.
    <div data-page className="page-push mx-auto max-w-5xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback="/library" />
      <header className="mb-4">
        <h1 className="text-[30px] font-black tracking-[-0.03em]">Reciters</h1>
        <p className="mt-1 text-sm text-muted">
          {reciters.length} {reciters.length === 1 ? "reciter" : "reciters"}
        </p>
      </header>

      <RecitersBrowser reciters={reciters} followed={followed} />
    </div>
  );
}
