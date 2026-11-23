import PrivacyPolicy from "@/components/privacy-policy";
import PublicPage from "@/components/public-page";

export const metadata = { title: "Privacy Policy · Layl" };

/**
 * The privacy policy at an address anyone can open, signed in or not:
 * Apple's App Store asks for exactly that, and a reviewer has no invite.
 * Public in proxy.ts. Inside the app the same text is Settings → Privacy.
 */
export default function PublicPrivacyPage() {
  return (
    <PublicPage>
      <PrivacyPolicy />
    </PublicPage>
  );
}
