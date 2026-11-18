"use client";

import { ArrowDownToLine } from "lucide-react";
import PrefetchLink from "@/components/prefetch-link";
import { useDownloads } from "@/components/use-downloads";

/** Library's Downloaded row, under Favorites — only once something is saved. */
export default function DownloadedRow() {
  const { saved } = useDownloads();
  if (saved.size === 0) return null;
  return (
    <li>
      <PrefetchLink
        href="/library/downloaded"
        className="flex items-center gap-3 rounded-lg px-2 py-3 transition hover:bg-surface-2/40"
      >
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-surface-2 text-accent">
          <ArrowDownToLine size={18} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">Downloaded</p>
          <p className="text-xs text-muted tabular-nums">
            {saved.size} {saved.size === 1 ? "recitation" : "recitations"}
          </p>
        </div>
      </PrefetchLink>
    </li>
  );
}
