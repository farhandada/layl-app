"use client";

import { useState } from "react";
import { ArrowDownToLine, CircleCheck } from "lucide-react";
import { useToast } from "@/components/toast-provider";
import { useDownloads } from "@/components/use-downloads";
import { absolute, download } from "@/lib/downloads";
import type { PlayerTrack } from "@/lib/types";

/**
 * Saves every recitation in a playlist for offline listening, one after
 * another (in parallel they'd fight over a phone's connection and each finish
 * later). Shows how many are saved, and stands down once they all are.
 */
export default function DownloadAllButton({ tracks }: { tracks: PlayerTrack[] }) {
  const toast = useToast();
  const { saved } = useDownloads();
  const [running, setRunning] = useState<{ done: number; of: number } | null>(null);
  const [justSaved, setJustSaved] = useState(false);

  if (tracks.length === 0) return null;
  const savedCount =
    typeof window === "undefined" ? 0 : tracks.filter((t) => saved.has(absolute(t.audioUrl))).length;
  const allSaved = savedCount === tracks.length;

  async function run() {
    const todo = tracks.filter((t) => !saved.has(absolute(t.audioUrl)));
    setRunning({ done: 0, of: todo.length });
    let failed = 0;
    for (let i = 0; i < todo.length; i++) {
      try {
        await download(todo[i].audioUrl, todo[i]);
      } catch {
        failed++;
      }
      setRunning({ done: i + 1, of: todo.length });
    }
    setRunning(null);
    if (!failed) setJustSaved(true);
    toast(failed ? `Saved ${todo.length - failed} of ${todo.length}. Try again for the rest.` : "Playlist saved for offline");
  }

  return (
    <button
      onClick={() => void run()}
      disabled={running !== null || allSaved}
      className={`flex min-h-12 items-center gap-2 rounded-full border px-4 py-2.5 text-sm font-semibold transition sm:px-5 ${
        allSaved ? "border-accent bg-accent/15 text-accent" : "border-border text-text hover:border-accent hover:text-accent"
      } disabled:cursor-default`}
    >
      {/* The tick pops in when this tap finished the set, not on a playlist
          that opens downloaded (the follow button's tick-in). */}
      {allSaved ? <CircleCheck size={16} className={justSaved ? "tick-in" : undefined} /> : <ArrowDownToLine size={16} />}
      {running
        ? `Saving ${running.done + 1} of ${running.of}…`
        : allSaved
          ? "Downloaded"
          : savedCount > 0
            ? `Download ${tracks.length - savedCount} more`
            : "Download"}
    </button>
  );
}
