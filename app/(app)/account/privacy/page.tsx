import BackButton from "@/components/back-button";
import DeleteMyData from "@/components/delete-my-data";
import { currentAccount } from "@/lib/account";

export const dynamic = "force-dynamic";
export const metadata = { title: "Privacy · Layl" };

/**
 * Settings → Privacy: what Layl keeps about a listener, who sees it, and how
 * to take it back.
 *
 * Asked for by the owner ahead of the first testers (Nov 2026): "it should be
 * clear I don't collect any data except how much they listen". An audit that
 * day found that true of what the owner is *shown* and not of what is
 * *stored* — resume points, favorites and playlists live on the server, or
 * they could not follow a person to a new phone — so the screen says both,
 * as three lists. Each line is checked against the code, not written from
 * memory: "The owner sees" is exactly what Settings → Testers draws
 * (lib/testers.ts and the Feedback list), "Kept for you" is every table that
 * carries an account in prisma/schema.prisma, and "Never collected" is what
 * neither the schema nor any request holds. Change one of those and this
 * screen has to change with it.
 *
 * The same for the owner, who reads it as the thing their testers are told;
 * only a tester gets the button, since the owner's account can't be deleted.
 */
const OWNER_SEES = [
  "Your name",
  "When you last opened Layl",
  "Days and minutes you listened",
  "Feedback you send",
];
const KEPT_FOR_YOU = [
  "Favorites, playlists and reciters you follow",
  "What you played and where you left off",
  "Your streak, daily goal and picture",
  "Your reminder time, if you set one",
];
const NEVER = [
  "Location, contacts, microphone, camera",
  "Email, phone number, password",
  "Your phone's address",
  "Ads, trackers, analytics",
];

export default async function PrivacyPage() {
  const { role } = await currentAccount();
  return (
    <div data-page className="page-push mx-auto max-w-2xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback="/account/settings" />
      <h1 className="mt-2 mb-6 text-2xl font-bold tracking-tight">Privacy</h1>

      <List title="The owner sees" items={OWNER_SEES} />
      <List title="Kept for you" items={KEPT_FOR_YOU} />
      <List title="Never collected" items={NEVER} />

      <section className="mb-6">
        <h2 className="mb-1 text-base font-semibold">Audio</h2>
        <div className="flex min-h-12 items-center gap-3 px-1 py-3">
          <span className="flex-1 text-sm">Streams from</span>
          <span className="text-sm text-muted">mp3quran.net, Cloudflare</span>
        </div>
      </section>

      {role !== "admin" && (
        <div className="mt-10 mb-6 flex justify-center">
          <DeleteMyData className="min-h-12 rounded-full border border-red-400/40 px-10 text-sm font-semibold text-red-400 transition active:scale-[0.98]" />
        </div>
      )}
    </div>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  return (
    <section className="mb-6">
      <h2 className="mb-1 text-base font-semibold">{title}</h2>
      <ul className="divide-y divide-border/60">
        {items.map((item) => (
          <li key={item} className="flex min-h-12 items-center px-1 py-3 text-sm">
            {item}
          </li>
        ))}
      </ul>
    </section>
  );
}
