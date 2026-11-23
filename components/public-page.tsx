import Link from "next/link";

/**
 * The frame of a page anyone can open, signed in or not: /privacy and
 * /support, the two addresses the App Store asks for. No player, tab bar or
 * account around it, so the wordmark says whose page it is, set as the
 * sign-in screen sets it.
 */
export default function PublicPage({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-dvh bg-bg pt-safe pb-safe">
      <div className="mx-auto max-w-2xl px-5 pt-6 pb-16 md:pt-12">
        <Link href="/" className="mb-8 inline-flex min-h-11 items-center text-[15px] font-bold tracking-[0.25em] text-accent">
          LAYL
        </Link>
        {children}
      </div>
    </main>
  );
}
