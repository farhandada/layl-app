import PlayerProvider from "@/components/player-provider";
import PlayerBar from "@/components/player-bar";
import ToastProvider from "@/components/toast-provider";
import StreakToast from "@/components/streak-toast";
import { BottomNav, Sidebar } from "@/components/nav";

export default function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <PlayerProvider>
      {/* Inside the player provider so a toast can sit above the player bar. */}
      <ToastProvider>
        {/* Inside the toast provider so it can raise one; see streak-toast.tsx. */}
        <StreakToast />

        <div className="flex min-h-dvh">
          <Sidebar />
          {/* Bottom padding clears the fixed player + nav stack. */}
          <main className="min-w-0 flex-1 pb-44 md:pb-32">{children}</main>
        </div>

        <div className="fixed inset-x-0 bottom-0 z-40 pb-safe">
          <PlayerBar />
          <BottomNav />
        </div>
      </ToastProvider>
    </PlayerProvider>
  );
}
