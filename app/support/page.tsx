import Link from "next/link";
import PublicPage from "@/components/public-page";
import { POLICY_CONTACT } from "@/components/privacy-policy";

export const metadata = { title: "Support · Layl" };

/**
 * Support, at an address anyone can open: the App Store asks for a support
 * URL with a way to reach the developer, beside the privacy policy's. Public
 * in proxy.ts. Every answer here describes the app as it is; check it when
 * what it names changes (the invite code, reminders being Home Screen only,
 * Delete my data, the Request a reciter button).
 */
export default function SupportPage() {
  return (
    <PublicPage>
      <article className="text-[15.5px] leading-[1.7] text-text/80">
        <h1 className="text-[32px] leading-tight font-semibold tracking-[-0.02em] text-text">Support</h1>
        <p className="mt-7 text-[17px] leading-relaxed text-text">
          Questions, problems or ideas: write to us and we’ll answer.
        </p>
        <a
          href={`mailto:${POLICY_CONTACT}`}
          className="mt-1 inline-flex min-h-11 items-center font-medium text-text underline decoration-muted underline-offset-4"
        >
          {POLICY_CONTACT}
        </a>
        <p className="mt-1 text-sm text-muted">Inside the app, Feedback at the top of Home reaches us too.</p>

        <Question title="How do I sign in?">
          Layl is invite only for now. Open the invite link you were sent, or type the code from it on the sign-in
          screen. Settings shows your code if you need it again.
        </Question>
        <Question title="Reminders don’t arrive">
          Daily reminders need Layl added to your Home Screen, and notifications allowed for it in your phone’s
          settings. Set the time in Settings → Daily reminder.
        </Question>
        <Question title="Can I listen offline?">
          Yes. Download a recitation from its menu, and it plays with no connection. Settings → Downloads shows what
          is saved and removes it.
        </Question>
        <Question title="Can you add a reciter?">
          Tap Request a reciter at the top of Home and tell us who.
        </Question>
        <Question title="Is a recitation on Layl yours?">
          If you recited it, or it was posted on your channel, you can ask for the credit to be changed or for it to
          be taken down.{" "}
          <Link href="/claim" className="font-medium text-text underline decoration-muted underline-offset-4">
            Send a request
          </Link>
        </Question>
        <Question title="How do I delete my account?">
          Settings → Privacy → Delete my data removes your account and everything in it at once. You can also write
          to us and we’ll do it for you.
        </Question>

        <p className="mt-12 text-sm">
          <Link href="/privacy" className="inline-flex min-h-11 items-center underline decoration-muted underline-offset-4">
            Privacy Policy
          </Link>
        </p>
        <p className="text-xs text-muted">© 2026 Layl</p>
      </article>
    </PublicPage>
  );
}

function Question({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-9 border-t border-border/60 pt-6">
      <h2 className="mb-2 text-[17px] font-semibold text-text">{title}</h2>
      <p>{children}</p>
    </section>
  );
}
