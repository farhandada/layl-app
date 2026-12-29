"use client";

import { useEffect, useId } from "react";
import { createPortal } from "react-dom";

type Choice = { label: string; onPick: () => void };

/** Past this a label is wider than half the box, and the phone's own alert stacks its buttons. */
const HALF_WIDTH_CHARS = 14;

/**
 * A question asked as the phone's own alert asks one: a small box mid-screen,
 * two plain text buttons, the system's font. The daily goal's (the owner's
 * pick, Dec 14 2026) and the time zone's on a trip (Dec 29 2026). On
 * `document.body`, above any sheet it was asked from (z-70) and under a toast
 * (z-80).
 *
 * `main` is the bold one. With `onDismiss` a tap outside or Escape leaves it
 * unanswered; without, it waits for one of the two, as iOS does.
 */
export default function PhoneAlert({
  title,
  line,
  other,
  main,
  leaving = false,
  busy = false,
  onDismiss,
}: {
  title: string;
  line: string;
  other: Choice;
  main: Choice;
  leaving?: boolean;
  busy?: boolean;
  onDismiss?: () => void;
}) {
  const id = useId();
  useEffect(() => {
    if (!onDismiss) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onDismiss();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onDismiss]);

  const stacked = Math.max(other.label.length, main.label.length) > HALF_WIDTH_CHARS;
  const line05 = "border-[rgb(84_84_88/0.65)]";
  return createPortal(
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={`${id}-t`}
      aria-describedby={`${id}-d`}
      data-leaving={leaving || undefined}
      className="goal-alert fixed inset-0 z-[75] grid place-items-center"
      style={{ fontFamily: "-apple-system, system-ui, sans-serif" }}
    >
      <div className="goal-alert-dim absolute inset-0 bg-black/45" onClick={onDismiss} />
      <div className="goal-alert-box relative w-[270px] overflow-hidden rounded-[14px] bg-[rgb(37_40_44/0.96)] text-center text-white backdrop-blur-xl">
        <div className="px-4 pt-[19px] pb-5">
          <p id={`${id}-t`} className="text-[17px] leading-[22px] font-semibold tracking-[-0.4px]">
            {title}
          </p>
          <p id={`${id}-d`} className="mt-0.5 text-[13px] leading-[18px] whitespace-pre-line">
            {line}
          </p>
        </div>
        <div className={`flex border-t-[0.5px] ${line05} text-[17px] tracking-[-0.4px] text-accent ${stacked ? "flex-col-reverse" : ""}`}>
          <button
            type="button"
            onClick={other.onPick}
            disabled={busy && !onDismiss}
            className={`h-12 px-2 active:bg-white/10 disabled:opacity-50 ${stacked ? "w-full" : `flex-1 border-r-[0.5px] ${line05}`}`}
          >
            <span className="block truncate">{other.label}</span>
          </button>
          <button
            type="button"
            onClick={main.onPick}
            disabled={busy}
            className={`h-12 px-2 font-semibold active:bg-white/10 disabled:opacity-50 ${stacked ? `w-full border-b-[0.5px] ${line05}` : "flex-1"}`}
          >
            <span className="block truncate">{main.label}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
