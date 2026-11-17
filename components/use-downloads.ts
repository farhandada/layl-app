"use client";

import { useSyncExternalStore } from "react";
import {
  absolute,
  getDownloadsSnapshot,
  getServerDownloadsSnapshot,
  subscribeDownloads,
} from "@/lib/downloads";

/** What's saved on this phone, and what's downloading. See lib/downloads.ts. */
export function useDownloads() {
  return useSyncExternalStore(subscribeDownloads, getDownloadsSnapshot, getServerDownloadsSnapshot);
}

/** One recitation's state: saved, downloading (0..1), or neither. */
export function useDownloadState(url: string): { saved: boolean; progress: number | null } {
  const { saved, progress } = useDownloads();
  if (typeof window === "undefined") return { saved: false, progress: null };
  const key = absolute(url);
  return { saved: saved.has(key), progress: progress.get(key) ?? null };
}
