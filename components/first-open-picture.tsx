"use client";

import { Check } from "lucide-react";
import { AccountPicture } from "@/components/account-avatar";
import {
  ARABIC_LETTERS,
  AVATAR_COLORS,
  AVATAR_COLOR_IDS,
  EMBLEM_IDS,
  formatAvatar,
  type Avatar,
  type EmblemId,
} from "@/lib/account-identity";

/**
 * First-open's picture step (the owner, Nov 27 2026: "pressing on and stuff
 * like that, it's just not smooth at all … see what's best practice", then
 * "go for the Arabic letter first … but also have it where there's like the
 * emblems also there at the bottom").
 *
 * Every choice is on the screen at once and already drawn as the picture it
 * would be, the way Netflix and Discord offer profile pictures: the thirty
 * Arabic letters as a grid, the six emblems in a row under them. One tap
 * takes one, and the one taken grows and wears a ring; nothing dims under
 * the thumb, and there is no separate preview to keep in step with a tile
 * tapped somewhere else, which is where the old chooser's stiffness came
 * from.
 *
 * It was a wheel of letters for an hour, opening on the name's own Latin
 * initial. The owner turned both down: "I don't like how it opens up on
 * like an English initial", and "swiping around, it'd just be way too hard
 * for them to find it" — thirty letters one at a time is a long way to م.
 * So nothing is picked when it opens (no Arabic letter can be worked out
 * from a name: "A" is ا for Ahmad and ع for Aisha), and Done waits for a
 * pick; Skip is there for whoever wants none.
 */
const EMBLEM_NAMES: Record<EmblemId, string> = {
  crescent: "Crescent",
  lantern: "Lantern",
  book: "Book",
  mosque: "Mosque",
  mat: "Prayer mat",
  arch: "Arch",
};

type Option = { key: string; name: string; avatar: Avatar };

function emblemOptions(value: Avatar): Option[] {
  return [
    { key: "initial", name: "Your initial", avatar: { kind: "initial", color: value.color } },
    ...EMBLEM_IDS.map((id) => ({ key: id, name: EMBLEM_NAMES[id], avatar: { kind: "emblem", emblem: id, color: value.color } as Avatar })),
  ];
}
function letterOptions(value: Avatar): Option[] {
  return ARABIC_LETTERS.map(({ letter }) => ({ key: letter, name: letter, avatar: { kind: "arabic", letter, color: value.color } as Avatar }));
}
const same = (a: Avatar, b: Avatar) => formatAvatar({ ...a, color: "green" }) === formatAvatar({ ...b, color: "green" });

function Colours({ value, onChange }: { value: Avatar; onChange: (a: Avatar) => void }) {
  return (
    <div role="radiogroup" aria-label="Color" className="flex justify-center gap-1">
      {AVATAR_COLOR_IDS.map((id) => {
        const on = value.color === id;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={id}
            data-quiet-press
            onClick={() => onChange({ ...value, color: id })}
            className="flex size-12 items-center justify-center rounded-full"
          >
            <span
              className="flex items-center justify-center rounded-full transition-all duration-300 ease-[cubic-bezier(0.3,1.4,0.5,1)]"
              style={{ background: AVATAR_COLORS[id].ink, width: on ? 38 : 26, height: on ? 38 : 26 }}
            >
              {on && <Check size={17} strokeWidth={3} className="text-black/70" />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Choice({ option, on, size, onPick }: { option: Option; on: boolean; size: number; onPick: (a: Avatar) => void }) {
  return (
    <button
      type="button"
      aria-label={option.name}
      aria-pressed={on}
      data-quiet-press
      onClick={() => onPick(option.avatar)}
      className="flex items-center justify-center rounded-full"
      style={{ width: size + 8, height: size + 8 }}
    >
      <span
        className="block rounded-full transition-[transform,box-shadow] duration-300 ease-[cubic-bezier(0.3,1.4,0.5,1)]"
        style={{
          transform: on ? "scale(1.14)" : "scale(1)",
          boxShadow: on ? "0 0 0 2px var(--color-bg), 0 0 0 4px var(--color-accent)" : "0 0 0 0 transparent",
        }}
      >
        <AccountPicture size={size} avatar={option.avatar} />
      </span>
    </button>
  );
}

export function PictureChoices({ value, onChange }: { value: Avatar; onChange: (a: Avatar) => void }) {
  const letters = letterOptions(value);
  const emblems = emblemOptions(value).slice(1);
  return (
    <div>
      <Colours value={value} onChange={onChange} />
      {/* Right to left, as the alphabet runs. */}
      <div dir="rtl" className="mt-1 grid grid-cols-6 place-items-center gap-y-1">
        {letters.map((o) => (
          <Choice key={o.key} option={o} on={same(o.avatar, value)} size={44} onPick={onChange} />
        ))}
      </div>
      <p className="mt-3 text-center text-[11px] font-bold tracking-[0.14em] text-muted uppercase">Or an emblem</p>
      <div className="mt-1 grid grid-cols-6 place-items-center">
        {emblems.map((o) => (
          <Choice key={o.key} option={o} on={same(o.avatar, value)} size={44} onPick={onChange} />
        ))}
      </div>
    </div>
  );
}
