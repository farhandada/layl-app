import BackButton from "@/components/back-button";
import DownloadedList from "@/components/downloaded-list";

export const metadata = { title: "Downloaded · Layl" };

/**
 * What this phone has saved for offline, as a collection beside Favorites —
 * Spotify keeps its downloads in the library, and here they were only a count
 * in Settings. The list is the phone's own (lib/downloads.ts), so the page is
 * a shell and the client fills it.
 */
export default function DownloadedPage() {
  return (
    <div data-page className="page-push mx-auto max-w-5xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback="/library" />
      <DownloadedList />
    </div>
  );
}
