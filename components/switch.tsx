"use client";

/**
 * An on/off switch, drawn as iOS draws one. The label is spoken, not shown:
 * the row it sits in says what it is.
 */
export default function Switch({
  on,
  label,
  onChange,
}: {
  on: boolean;
  label: string;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      // 48px target around a 30px-tall track.
      className="flex h-12 w-16 shrink-0 items-center justify-center"
    >
      <span
        className={`relative h-[30px] w-[50px] rounded-full transition-colors ${
          on ? "bg-accent" : "bg-surface-2 ring-1 ring-border"
        }`}
      >
        <span
          // left-0, or the knob sits where text would: a button centres its
          // text, which put the knob half a track to the right, off its end.
          className={`absolute top-[3px] left-0 h-6 w-6 rounded-full bg-white shadow transition-transform ${
            on ? "translate-x-[23px]" : "translate-x-[3px]"
          }`}
        />
      </span>
    </button>
  );
}
