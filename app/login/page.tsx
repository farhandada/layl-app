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

      <div className="login-copy relative mx-auto -mt-10 flex w-full max-w-md flex-col px-7 pb-[calc(2.5rem+env(safe-area-inset-bottom))]">
        <p className="text-[15px] font-bold tracking-[0.25em] text-accent">LAYL</p>
        <h1 className="mt-3 mb-7 text-[44px] leading-none font-black tracking-[-0.04em]">
          Your reciters.
          <br />
          One place.
        </h1>
        <LoginForm
          next={target}
          initialError={
            error === "limited"
              ? "Too many tries. Wait a few minutes."
              : error
                ? error === "invite"
                  ? "That invite isn't active"
                  : error === "invite-used"
                    ? "That invite link has been used. Sign in with your code."
                    : "Incorrect password or code"
                : null
          }
        />
        {/* The policy is public (app/privacy), and the App Store expects a
            way to it from where an account begins. */}
        <Link href="/privacy" className="mt-5 flex min-h-11 items-center justify-center text-xs text-muted">
          Privacy Policy
        </Link>
      </div>
    </main>
  );
}
