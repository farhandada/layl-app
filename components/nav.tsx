"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Library, Search, Upload } from "lucide-react";

const LINKS = [
  { href: "/", label: "Home", icon: Home },
  { href: "/search", label: "Search", icon: Search },
  { href: "/library", label: "Library", icon: Library },
  { href: "/admin", label: "Add", icon: Upload },
] as const;

function useIsActive() {
  const pathname = usePathname();
  return (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);
}

export function BottomNav() {
  const isActive = useIsActive();

  return (
    <nav className="flex border-t border-border bg-surface/95 backdrop-blur-lg md:hidden">
      {LINKS.map(({ href, label, icon: Icon }) => {
        const active = isActive(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`flex flex-1 flex-col items-center gap-1 py-2.5 text-[10px] transition ${
              active ? "text-accent" : "text-muted"
            }`}
          >
            <Icon size={20} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

export function Sidebar() {
  const isActive = useIsActive();

  return (
    <aside className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col gap-1 border-r border-border bg-surface px-3 py-6 md:flex">
      <Link href="/" className="mb-6 flex items-center gap-2 px-3">
        <span className="text-xl text-accent">☾</span>
        <span className="font-semibold tracking-tight">Recitations</span>
      </Link>

      {LINKS.map(({ href, label, icon: Icon }) => {
        const active = isActive(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition ${
              active
                ? "bg-surface-2 text-text"
                : "text-muted hover:bg-surface-2/60 hover:text-text"
            }`}
          >
            <Icon size={18} />
            {label}
          </Link>
        );
      })}

      <form action="/api/auth/logout" method="post" className="mt-auto">
        <button
          type="submit"
          className="w-full rounded-lg px-3 py-2 text-left text-sm text-muted transition hover:text-text"
        >
          Sign out
        </button>
      </form>
    </aside>
  );
}
