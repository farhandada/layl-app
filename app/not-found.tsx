import Link from "next/link";

/**
 * An address that matches no route at all (a typo, an old URL). Outside the
 * (app) group, so it has no tab bar — the colours alone keep it from being the
 * black-on-black default.
 */
export default function RootNotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 px-6 text-center">
      <h1 className="text-2xl font-bold tracking-tight">Not found</h1>
      <p className="text-sm text-muted">There&rsquo;s nothing at this address.</p>
      <Link
        href="/"
        className="mt-3 inline-flex min-h-12 items-center rounded-full bg-accent px-7 text-sm font-bold text-black"
      >
        Go to Home
      </Link>
    </main>
  );
}
