"use client";

import { useEffect, useState } from "react";
import { clearAudioLog, readAudioLog, type AudioLogEntry } from "@/lib/audio-session";

/**
 * What this phone's audio did, newest first: every play, pause and change of
 * the audio session (lib/audio-session.ts). For one question — does another
 * app's sound interrupt Layl — which no Simulator here can answer, so the
 * phone writes it down and Copy carries it into a message.
 */
export default function AudioLog() {
  // Read after the first paint, not during it: the server has no log, and
  // reading it in the first render made that render disagree with the
  // server's. From a callback, for the set-state-in-effect rule.
  const [entries, setEntries] = useState<AudioLogEntry[]>([]);
  useEffect(() => {
    void Promise.resolve().then(() => setEntries(readAudioLog().reverse()));
  }, []);
  const [copied, setCopied] = useState(false);

  const text = entries.map((e) => `${clock(e.at)}  ${e.what}${e.detail ? `  ${e.detail}` : ""}`).join("\n");

  return (
    <>
      <div className="mb-4 flex gap-3">
        <button
          type="button"
          onClick={() =>
            void navigator.clipboard.writeText(text).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
          className="min-h-12 flex-1 rounded-full bg-text text-sm font-semibold text-bg transition active:scale-[0.98]"
        >
          {copied ? "Copied" : "Copy"}
        </button>
        <button
          type="button"
          onClick={() => {
            clearAudioLog();
            setEntries([]);
            setCopied(false);
          }}
          className="min-h-12 flex-1 rounded-full bg-surface-2 text-sm font-semibold transition active:scale-[0.98]"
        >
          Clear
        </button>
      </div>
      {entries.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted">Nothing yet</p>
      ) : (
        <ol className="divide-y divide-border/60 font-mono text-xs">
          {entries.map((e, i) => (
            <li key={`${e.at}-${i}`} className="py-2">
              <span className="text-muted">{clock(e.at)}</span> <span className="font-semibold">{e.what}</span>
              {e.detail && <span className="block text-muted">{e.detail}</span>}
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

// To the tenth of a second: "app shown" and a play in the same second was
// the one question the first paste couldn't settle.
function clock(at: number): string {
  const d = new Date(at);
  return `${d.toLocaleTimeString("en-GB", { hour12: false })}.${Math.floor(d.getMilliseconds() / 100)}`;
}
