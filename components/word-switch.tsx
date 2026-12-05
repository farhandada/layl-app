"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * Two or more words, and a green line that slides under the one showing: the
 * switch the owner picked for Most listened's sheet (Dec 4 2026, switch 3 of
 * three, after a solid green pill was turned down), used on a circle's
 * Today / This week too. Each word is a 48px button; the line keeps green to
 * an accent.
 */
export default function WordSwitch<T extends string>({
  options,
  value,
  onPick,
  className = "",
}: {
  options: { value: T; label: string }[];
  value: T;
  onPick: (value: T) => void;
  className?: string;
}) {
  const row = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLSpanElement>(null);

  // The line is put under the word showing by measuring it: the words are
  // not one width.
  useLayoutEffect(() => {
    const word = row.current?.querySelector<HTMLElement>('[aria-pressed="true"] span');
    if (!word || !line.current || !row.current) return;
    const from = row.current.getBoundingClientRect().left;
    const at = word.getBoundingClientRect();
    line.current.style.width = `${at.width}px`;
    line.current.style.transform = `translateX(${at.left - from}px)`;
  }, [value, options]);

  return (
    <div ref={row} className={`relative flex shrink-0 ${className}`}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onPick(o.value)}
          className={`flex min-h-12 items-center px-2.5 text-[15px] font-semibold transition-colors duration-200 ${
            value === o.value ? "text-text" : "text-muted"
          }`}
        >
          <span>{o.label}</span>
        </button>
      ))}
      <span
        ref={line}
        aria-hidden="true"
        className="pointer-events-none absolute bottom-2 left-0 h-0.5 rounded-full bg-accent transition-[transform,width] duration-[380ms] ease-[cubic-bezier(0.32,0.72,0,1)]"
      />
    </div>
  );
}
