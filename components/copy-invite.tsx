"use client";

import { useState } from "react";

/**
 * On a circle's page seen signed out: someone already on Layl, whose sign-in
 * lives in the Home Screen app and not in Safari. Copies the link to paste
 * into the app's "Join with a code", rather than have them make a second
 * account or go looking for their code.
 */
export default function CopyInvite({ link, className }: { link: string; className: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() =>
          navigator.clipboard
            .writeText(link)
            .then(() => setCopied(true))
            .catch(() => {})
        }
      >
        {copied ? "Copied" : "Copy for the app"}
      </button>
      {copied && (
        <p role="status" className="col-span-2 pt-1 text-[13px] text-muted">
          In Layl: Join with a code, then paste
        </p>
      )}
    </>
  );
}
