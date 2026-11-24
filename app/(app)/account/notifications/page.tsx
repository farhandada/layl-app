import BackButton from "@/components/back-button";
import NotificationsSettings from "@/components/notifications-settings";

export const metadata = { title: "Notifications · Layl" };

/**
 * Settings → Notifications, and the streak sheet's Remind me. Everything on
 * it is this phone's (a push subscription is a phone), so the whole screen
 * is drawn on the phone: components/notifications-settings.tsx.
 */
export default function NotificationsPage() {
  return (
    <div data-page className="page-push mx-auto max-w-2xl px-4 pt-1 pb-6 md:px-8 md:pt-10">
      <BackButton fallback="/account/settings" />
      <h1 className="mt-1 mb-5 text-3xl font-bold tracking-tight">Notifications</h1>
      <NotificationsSettings />
    </div>
  );
}
