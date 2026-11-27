import Link from "next/link";
import LoginForm from "@/components/login-form";
import NightSky from "@/components/night-sky";

export const metadata = { title: "Sign in · Layl" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const { next, error } = await searchParams;

  // Only allow same-site redirects, so a crafted ?next= can't bounce elsewhere.
  // A backslash counts too: browsers read "/\evil.com" as "//evil.com".
  const target =
    next &&
    next.startsWith("/") &&
    !next.startsWith("//") &&
    !next.includes("\\") &&
    // Browsers drop tabs and newlines, so "/\t/evil.com" leaves the site.
    !/[\u0000-\u001f\u007f]/.test(next)
      ? next
      : "/";

  return (
    <main className="flex min-h-dvh flex-col bg-bg">
      {/* Fills everything above the form, which sits on the water's fade.
          The scene keeps the moon clear of the ayah at any length (it has a
          floor of its own height), so on a short screen the page scrolls. */}
      <NightSky className="flex-1" />

      {/* One centre line down the screen: the ayah and the moon above are
          centred, and this half used to sit on the left under them (the
          owner's pick, Nov 26 2026, option 1 of mockups/login/whole). The
          big "Your reciters. One place." went with it: the screen's one job
          is the code, and the heading says so. */}
      <div className="login-copy relative mx-auto -mt-10 flex w-full max-w-md flex-col px-7 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-center">
        <p className="text-[15px] font-bold tracking-[0.25em] text-accent">LAYL</p>
        <LoginForm
          next={target}
          initialError={
            error === "limited"
              ? "Too many tries. Wait a few minutes."
              : error
                ? error === "invite"
                  ? "That invite isn't active"
                  : error === "invite-used"
                    ? "That link has been used. Enter your code."
                    : "That didn't work"
                : null
          }
        />
        {/* The policy is public (app/privacy), and the App Store expects a
            way to it from where an account begins. "Invite only" is for
            whoever lands here with no code: until it was written, nothing on
            the screen said why there was nowhere to sign up. */}
        <p className="flex min-h-11 items-center justify-center gap-2.5 text-xs text-muted">
          Invite only
          <span aria-hidden className="h-[3px] w-[3px] rounded-full bg-[#5a6673]" />
          <Link href="/privacy" className="flex min-h-11 items-center">
            Privacy Policy
          </Link>
        </p>
      </div>
    </main>
  );
}
