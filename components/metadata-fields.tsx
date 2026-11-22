"use client";

import { SURAH_NAMES, ayahRangeProblem } from "@/lib/surahs";

/**
 * Shared form controls for surah/ayah metadata.
 *
 * Used by both the import form and the edit dialog, so a correction offers
 * exactly the same choices as the original import.
 */

export function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium tracking-wide text-muted uppercase">
        {label}
      </span>
      {children}
    </label>
  );
}

export function SurahField({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <Field label="Surah">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-border bg-surface h-12 px-3 py-2 text-sm focus:border-accent focus:outline-none"
      >
        <option value="">Not a specific surah</option>
        {SURAH_NAMES.map((name, i) => (
          <option key={name} value={i + 1}>
            {i + 1}. {name}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function AyahField({
  start,
  end,
  onStart,
  onEnd,
  surah,
}: {
  start: string;
  end: string;
  onStart: (v: string) => void;
  onEnd: (v: string) => void;
  /** The surah picked beside it, as the form holds it; checks the range. */
  surah?: string;
}) {
  const problem = ayahRangeProblem(
    surah ? Number(surah) : null,
    start ? Number(start) : null,
    end ? Number(end) : null,
  );
  const cls =
    "w-full rounded-lg border border-border bg-surface min-h-12 px-3 py-2 text-sm placeholder:text-muted focus:border-accent focus:outline-none";

  return (
    <Field label="Ayah range (optional)">
      <div className="flex items-center gap-2">
        <input
          value={start}
          onChange={(e) => onStart(e.target.value.replace(/\D/g, ""))}
          placeholder="From"
          inputMode="numeric"
          className={cls}
        />
        <span className="shrink-0 text-sm text-muted">to</span>
        <input
          value={end}
          onChange={(e) => onEnd(e.target.value.replace(/\D/g, ""))}
          placeholder="To"
          inputMode="numeric"
          className={cls}
        />
      </div>
      <span className={`mt-1 block text-xs ${problem ? "text-red-400" : "text-muted"}`}>
        {problem ?? "Blank for the whole surah."}
      </span>
    </Field>
  );
}
