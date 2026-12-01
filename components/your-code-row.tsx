"use client";

import { Copy } from "lucide-react";
import { useToast } from "@/components/toast-provider";

/**
 * Settings → Your code: a tester's own sign-in code, tap to copy.
 *
 * Log out, Switch account and the session running out all land on a sign-in
 * screen asking for this code, and until Nov 2026 it was nowhere in the app:
 * the only copy was the owner's original message. The Home Screen app does
 * not share Safari's sign-in either, so the code is needed a second time on
 * the day it is installed.
 */
export default function YourCodeRow({
  code,
  className,
  icon,
}: {
  code: string;
  className: string;
  icon?: React.ReactNode;
}) {
  const toast = useToast();
  return (
    <button
      type="button"
      onClick={() =>
        navigator.clipboard
          .writeText(code)
          .then(() => toast("Code copied"))
          .catch(() => toast("Couldn't copy", { failed: true }))
      }
      className={className}
    >
      {icon}
      <span className="flex-1 text-base">Your code</span>
      <span className="font-mono text-base tracking-[0.12em] text-muted">{code}</span>
      <Copy size={16} className="text-muted" />
    </button>
  );
}
