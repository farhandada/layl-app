"use client";

import { useState } from "react";
import { Check, Pencil } from "lucide-react";
import { AccountPicture } from "@/components/account-avatar";
import BottomSheet from "@/components/bottom-sheet";
import { useAccountName, useAvatar, useRole } from "@/components/role-provider";
import { useToast } from "@/components/toast-provider";
import {
  ARABIC_LETTERS,
  AVATAR_COLORS,
  AVATAR_COLOR_IDS,
  EMBLEM_IDS,
  defaultColor,
  formatAvatar,
  identityFor,
  type Avatar,
  type AvatarColor,
  type EmblemId,
} from "@/lib/account-identity";

const COLOR_NAMES: Record<AvatarColor, string> = {
  green: "Green",
  indigo: "Indigo",
  gold: "Gold",
  sky: "Sky",
  sand: "Sand",
};
const EMBLEM_NAMES: Record<EmblemId, string> = {
  crescent: "Crescent",
  lantern: "Lantern",
  book: "Book",
  mosque: "Mosque",
  mat: "Prayer mat",
  arch: "Arch",
};

/**
 * The account screen's picture, and the sheet that changes it: an emblem or a
 * letter, and a colour (the owner's ask, Nov 2026, ahead of the first
 * testers). Everyone's own — a tester's as much as the owner's.
 *
 * **Nothing is kept until Save** (the owner, Nov 22 2026: "it's not pressing
 * save … we don't want them to be locked in on that until they press save").
 * It saved on every tap until then, so a tap to see how something looked was
 * already the choice, closing the sheet couldn't undo it, and nothing on the
 * screen said a choice had been kept. Now taps change a draft the preview
 * draws, Save keeps it (shown at once everywhere, put back with a toast if
 * the server refuses), and Cancel, a swipe down or a tap outside leave the
 * picture as it was.
 *
 * The Arabic letters are a grid to tap, not a field to type in: most of the
 * people this is for have no Arabic keyboard set up.
 */
export default function AvatarPicker({ size }: { size: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Change profile picture"
        className="relative shrink-0 rounded-full transition active:scale-[0.97]"
      >
        <AccountPicture size={size} />
        {/* A pencil on the rim, or nothing says the picture can be tapped. */}
        <span className="absolute right-0 bottom-0 flex h-8 w-8 items-center justify-center rounded-full bg-surface-2 text-text ring-2 ring-bg">
          <Pencil size={14} />
        </span>
      </button>

      {open && <PictureSheet onClose={() => setOpen(false)} />}
    </>
  );
}

function PictureSheet({ onClose }: { onClose: () => void }) {
  const { draft, setDraft, changed, save } = useAvatarDraft();
  return (
    <BottomSheet usage="sheet:picture" title="Profile picture" onClose={onClose}>
      <div className="px-5">
        <AvatarChooser value={draft} onChange={setDraft} previewSize={96} />
      </div>
      {/* Pinned to the sheet's foot: the letters' grid is taller than the
          sheet on a short phone, and Save must not scroll away under it. */}
      <div className="sticky bottom-0 mt-4 flex gap-3 border-t border-border/60 bg-surface px-5 pt-3 pb-2">
        <button
          type="button"
          onClick={onClose}
          className="h-12 flex-1 rounded-full bg-surface-2 text-sm font-semibold transition active:scale-[0.98]"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={!changed}
          onClick={() => {
            save();
            onClose();
          }}
          className="h-12 flex-1 rounded-full bg-accent text-sm font-semibold text-black transition active:scale-[0.98] disabled:opacity-40"
        >
          Save
        </button>
      </div>
    </BottomSheet>
  );
}

/**
 * A picture being chosen, and the one way it is kept. `draft` starts as the
 * saved picture (or the default a picture-less account is drawn with);
 * `save` shows it everywhere at once and tells the server behind it, putting
 * the old one back with a toast if that fails, rather than showing a pick
 * that isn't kept. Also the welcome's picture step (components/first-open.tsx).
 */
export function useAvatarDraft() {
  const [avatar, setAvatar] = useAvatar();
  const role = useRole();
  const toast = useToast();
  const [start] = useState<Avatar>(() => avatar ?? { kind: "initial", color: defaultColor(role) });
  const [draft, setDraft] = useState<Avatar>(start);
  const changed = formatAvatar(draft) !== formatAvatar(start) || avatar === null;

  function save(): Promise<boolean> {
    const before = avatar;
    const keep = draft;
    setAvatar(keep);
    return fetch("/api/account/avatar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ avatar: formatAvatar(keep) }),
    })
      .then((res) => {
        if (!res.ok) throw new Error();
        return true;
      })
      .catch(() => {
        setAvatar(before);
        toast("Couldn't save your picture. Try again.", { failed: true });
        return false;
      });
  }

  return { draft, setDraft, changed, save };
}

/**
 * The picture, its colours, and the emblems and letters to pick from. Draws
 * and changes `value` only; keeping it is the caller's (`useAvatarDraft`).
 *
 * Each emblem is offered as the picture it would make, in the colour picked,
 * rather than as a bare shape on a tile: what is tapped is what is kept, and
 * the colour row reads at once across all six.
 */
export function AvatarChooser({
  value,
  onChange,
  previewSize,
}: {
  value: Avatar;
  onChange: (avatar: Avatar) => void;
  previewSize: number;
}) {
  const role = useRole();
  const name = useAccountName();
  // Opens on the emblems, which are what this is mostly for, unless a letter
  // is what they have.
  const [tab, setTab] = useState<"emblem" | "letter">(value.kind === "arabic" ? "letter" : "emblem");
  const { ink, ring } = AVATAR_COLORS[value.color];
  // The name's own initial, whatever is picked now: what the "Initial" tile offers.
  const initial = identityFor(role, name).initial;
  // The picture before this one, left under the new one while it fades in:
  // emblem to letter (and one colour to the next) was a cut in one frame.
  // Kept in state during render, not in an effect.
  const [shown, setShown] = useState(value);
  const [before, setBefore] = useState<Avatar | null>(null);
  if (formatAvatar(shown) !== formatAvatar(value)) {
    setBefore(shown);
    setShown(value);
  }

  const tile = (on: boolean) =>
    `relative flex items-center justify-center rounded-2xl transition active:scale-95 ${
      on ? "bg-surface-2 ring-2 ring-accent" : "bg-surface-2/50"
    }`;

  // Visibility goes with the fade: at once coming in, after it going out.
  const panel = (on: boolean) =>
    `col-start-1 row-start-1 transition-[opacity,visibility] duration-200 motion-reduce:transition-none ${
      on ? "opacity-100" : "invisible opacity-0"
    }`;

  return (
    <>
      {/* The preview, with a glow in its own colour behind it. */}
      <div className="relative flex justify-center pt-2 pb-5">
        <span
          aria-hidden
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-60 blur-2xl transition-colors"
          style={{ width: previewSize * 1.4, height: previewSize * 1.4, background: ring }}
        />
        <span className="relative">
          {/* Keyed, so each new picture starts its own fade; the old one is
              whole underneath, so there is never a frame with neither. */}
          <span key={formatAvatar(value)} className="picture-in relative z-10 block rounded-full">
            <AccountPicture size={previewSize} avatar={value} />
          </span>
          {before && (
            <span aria-hidden className="absolute inset-0">
              <AccountPicture size={previewSize} avatar={before} />
            </span>
          )}
        </span>
      </div>

      <div role="radiogroup" aria-label="Color" className="flex justify-between px-1">
        {AVATAR_COLOR_IDS.map((id) => {
          const on = value.color === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={COLOR_NAMES[id]}
              onClick={() => onChange({ ...value, color: id })}
              className="flex h-12 w-12 items-center justify-center rounded-full transition active:scale-90"
            >
              <span
                className={`flex items-center justify-center rounded-full transition-all ${on ? "h-10 w-10" : "h-8 w-8"}`}
                style={{ background: AVATAR_COLORS[id].ink }}
              >
                {on && <Check size={18} strokeWidth={3} className="text-black/70" />}
              </span>
            </button>
          );
        })}
      </div>

      {/* One track with two segments, as iOS draws a choice of two. */}
      <div role="tablist" aria-label="Picture" className="relative mt-4 flex rounded-full bg-surface-2/70 p-1">
        {/* The selected pill is one piece that slides, on the sheets' own
            curve, moved by transform alone. */}
        <span
          aria-hidden
          data-thumb
          className={`absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-text shadow-sm transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none ${
            tab === "letter" ? "translate-x-full" : ""
          }`}
        />
        {(
          [
            ["emblem", "Emblem"],
            ["letter", "Letter"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`relative min-h-11 flex-1 rounded-full text-sm font-semibold transition-colors duration-200 ${
              tab === id ? "text-bg" : "text-muted"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Both stand in one cell and fade across, so the sheet is the taller
          one's height whichever shows: the letters are 136px taller, and
          swapped in a frame the whole sheet, the tabs under the thumb with
          it, jumped by that much (Dec 14 2026). The one not showing is out
          of reach and out of what is read out. */}
      <div className="mt-4 grid">
        <div
          role="tabpanel"
          data-tab="emblem"
          aria-label="Emblem"
          inert={tab !== "emblem"}
          className={`${panel(tab === "emblem")} grid grid-cols-3 content-start gap-2.5`}
        >
          {EMBLEM_IDS.map((id) => {
            const on = value.kind === "emblem" && value.emblem === id;
            const option: Avatar = { kind: "emblem", emblem: id, color: value.color };
            return (
              <button
                key={id}
                type="button"
                aria-label={EMBLEM_NAMES[id]}
                aria-pressed={on}
                onClick={() => onChange(option)}
                className={`${tile(on)} h-[92px]`}
              >
                <AccountPicture size={60} avatar={option} />
                {on && <Tick />}
              </button>
            );
          })}
        </div>
        <div
          role="tabpanel"
          data-tab="letter"
          aria-label="Letter"
          inert={tab !== "letter"}
          className={panel(tab === "letter")}
          style={{ color: ink }}
        >
          {/* The name's own first letter: what the picture was before there
              was a choice, and still the default. */}
          <button
            type="button"
            aria-pressed={value.kind === "initial"}
            onClick={() => onChange({ kind: "initial", color: value.color })}
            className={`${tile(value.kind === "initial")} min-h-12 w-full gap-3 px-4`}
          >
            <span className="font-arabic text-xl leading-none font-bold">{initial}</span>
            <span className="text-sm font-semibold text-text">Initial</span>
          </button>
          <div dir="rtl" className="mt-2.5 grid grid-cols-6 gap-2">
            {ARABIC_LETTERS.map(({ letter }) => {
              const on = value.kind === "arabic" && value.letter === letter;
              return (
                <button
                  key={letter}
                  type="button"
                  aria-label={letter}
                  aria-pressed={on}
                  onClick={() => onChange({ kind: "arabic", letter, color: value.color })}
                  className={`${tile(on)} h-12 font-arabic text-2xl leading-none font-bold`}
                >
                  {letter}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </>
  );
}

function Tick() {
  return (
    <span className="tick-in absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-accent text-black">
      <Check size={12} strokeWidth={3.5} />
    </span>
  );
}
