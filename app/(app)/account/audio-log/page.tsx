import BackButton from "@/components/back-button";
import AudioLog from "@/components/audio-log";

export const dynamic = "force-dynamic";
export const metadata = { title: "Audio log · Layl" };

/**
 * Settings → Audio log (owner only in Settings; the page itself reads only
 * this phone's own storage, so it shows nothing of anyone else's).
 */
export default function AudioLogPage() {
  return (
    <div data-page className="page-push mx-auto max-w-2xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback="/account/settings" />
      <h1 className="mt-2 mb-6 text-2xl font-bold tracking-tight">Audio log</h1>
      <AudioLog />
    </div>
  );
}
