import PrivacyPolicy from "@/components/privacy-policy";

export const metadata = { title: "Privacy Policy · Layl" };

/**
 * The privacy policy at an address anyone can open, signed in or not:
 * Apple's App Store asks for exactly that, and a reviewer has no invite.
 * Public in proxy.ts. Outside the (app) group, so it carries no player, tab
 * bar or account; inside the app the same text is Settings → Privacy.
 */
export default function PublicPrivacyPage() {
  return (
    <main className="min-h-dvh bg-bg pt-safe pb-safe">
      <div className="mx-auto max-w-2xl px-5 pt-6 pb-16 md:pt-12">
        <PrivacyPolicy />
      </div>
    </main>
  );
}
