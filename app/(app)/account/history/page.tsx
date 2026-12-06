import BackButton from "@/components/back-button";
import TrackList from "@/components/track-list";
import { dateKeyIn, TIME_ZONE_COOKIE } from "@/lib/time-zone";
import { getListeningHistory } from "@/lib/queries";
import { cookies } from "next/headers";

export const dynamic = "force-dynamic";
export const metadata = { title: "History · Layl" };

/**
 * Everything you've played, newest first and grouped by day, behind the
 * account screen's History row — Spotify keeps listening history
 * behind the profile too (the owner's pick, Nov 2026). Home's Pick up where
 * you left off is only what's unfinished; this is everything.
 */
export default async function HistoryPage() {
  const [days, zone] = await Promise.all([
    getListeningHistory(),
    cookies().then((c) => c.get(TIME_ZONE_COOKIE)?.value),
  ]);
  const { today, yesterday } = todayAndYesterday(zone);

  return (
    <div data-page className="page-push mx-auto max-w-2xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback="/account" />
      {/* "History", as the account screen's row that opens it says, and at
          Settings' size: it opened as "Recently played" in a smaller title,
          a different name from the row just tapped (the owner, Dec 6 2026). */}
      <h1 className="mt-1 mb-5 text-3xl font-bold tracking-tight">History</h1>
      {days.length === 0 && <p className="text-sm text-muted">Nothing played yet.</p>}
      {days.map((day) => (
        <section key={day.date} className="mb-6">
          <h2 className="mb-1 px-1 text-sm font-semibold text-muted">
            {day.date === today ? "Today" : day.date === yesterday ? "Yesterday" : formatDay(day.date)}
          </h2>
          <TrackList tracks={day.tracks} showReciter showNumber={false} />
        </section>
      ))}
    </div>
  );
}

/**
 * Today's and yesterday's date keys on the phone's calendar. A request is
 * rendered once, so reading the clock here is fine; it lives outside the
 * component because React asks renders to be pure.
 */
function todayAndYesterday(zone: string | undefined) {
  const now = new Date();
  return {
    today: dateKeyIn(zone ?? "UTC", now),
    yesterday: dateKeyIn(zone ?? "UTC", new Date(now.getTime() - 24 * 60 * 60 * 1000)),
  };
}

/** A YYYY-MM-DD key as "Mon 17 Nov", read as a calendar date. */
function formatDay(day: string): string {
  return new Date(`${day}T12:00:00`).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}
