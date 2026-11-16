import Link from "next/link";

/**
 * A reciter, playlist or page that isn't there — usually a link kept from
 * before something was deleted.
 *
 * Next's own 404 drew black text on this app's near-black background, so it
 * read as an empty screen, and its injected styles darkened the mini player's
 * title too (seen in the Simulator). Inside the (app) group so the tab bar and
 * player stay: whatever is playing keeps playing, and Home is one tap away.
 */
export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-center justify-center gap-3 px-6 text-center">
      <h1 className="text-2xl font-bold tracking-tight">Not found</h1>
      <p className="text-sm text-muted">
        This may have been removed, or the link is out of date.
      </p>
      <Link
        href="/"
        className="mt-3 inline-flex min-h-12 items-center rounded-full bg-accent px-7 text-sm font-bold text-black"
      >
        Go to Home
      </Link>
    </div>
  );
}
