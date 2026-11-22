"use client";

import { useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { AccountPicture } from "@/components/account-avatar";
import BottomSheet from "@/components/bottom-sheet";
import Emblem from "@/components/emblems";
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
  rose: "Rose",
  sky: "Sky",
  sand: "Sand",
};
const EMBLEM_NAMES: Record<EmblemId, string> = {
  crescent: "Crescent",
  moon: "Full moon",
  star: "Star",
  lantern: "Lantern",
  dome: "Dome",
  pattern: "Pattern",
  waves: "Waves",
  book: "Book",
};

/**
 * The account screen's picture, and the sheet that changes it: an emblem or a
 * letter, and a colour (the owner's ask, Nov 2026, ahead of the first
 * testers). Everyone's own — a tester's as much as the owner's.
 *
 * Every tap is the choice: there is no Save, because there is nothing to
 * weigh up before committing a picture only you see, and a sheet you have to
 * confirm is one more step than changing your mind is worth. The picture
 * changes at once everywhere on the phone (the provider holds it) and the
 * server is told behind it; if that fails it goes back to what it was, with
 * a toast, rather than showing a pick that isn't kept.
 *
 * The Arabic letters are a grid to tap, not a field to type in: most of the
 * people this is for have no Arabic keyboard set up.
 */
export default function AvatarPicker({ size }: { size: number }) {
  const [avatar, setAvatar] = useAvatar();
  const role = useRole();
  const name = useAccountName();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  // What the server last agreed to, to go back to if a save fails. A ref: it
  // is read in a callback and never drawn.
  const saved = useRef(avatar);

  const current: Avatar = avatar ?? { kind: "initial", color: defaultColor(role) };
  // Opens on the emblems, which are what the sheet is mostly for, unless a
  // letter is what they have picked.
  const [tab, setTab] = useState<"emblem" | "letter">(current.kind === "arabic" ? "letter" : "emblem");
  const { ink } = AVATAR_COLORS[current.color];
  // The name's own initial, whatever is picked now: what the "Initial" tile offers.
  const initial = identityFor(role, name).initial;

  // Saves go out one at a time, in the order tapped. A colour tapped straight
  // after an emblem is two requests, and whichever the server finished last
  // would have been what it kept; queued, the last tap is. Only the newest
  // pick's failure puts the picture back — an older one failing has already
  // been replaced on screen.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const newest = useRef(0);

  function pick(next: Avatar) {
    setAvatar(next);
    const mine = ++newest.current;
    queue.current = queue.current.then(() =>
      fetch("/api/account/avatar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatar: formatAvatar(next) }),
      })
        .then((res) => {
          if (!res.ok) throw new Error();
          saved.current = next;
        })
        .catch(() => {
          if (mine !== newest.current) return;
          setAvatar(saved.current);
          toast("Couldn't save. Try again.");
        }),
    );
  }

  const tile = (on: boolean) =>
    `flex items-center justify-center rounded-2xl transition active:scale-95 ${
      on ? "bg-surface-2 ring-2 ring-accent" : "bg-surface-2/60"
    }`;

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

      {open && (
        <BottomSheet title="Profile picture" onClose={() => setOpen(false)}>
          <div className="px-5 pb-3">
            <div className="flex justify-center pt-1 pb-4">
              <AccountPicture size={88} />
            </div>

            <div role="radiogroup" aria-label="Color" className="flex justify-between">
              {AVATAR_COLOR_IDS.map((id) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={current.color === id}
                  aria-label={COLOR_NAMES[id]}
                  onClick={() => pick({ ...current, color: id })}
                  className="flex h-12 w-12 items-center justify-center rounded-full transition active:scale-90"
                >
                  <span
                    className={`block h-8 w-8 rounded-full ${
                      current.color === id ? "ring-2 ring-text ring-offset-[3px] ring-offset-surface" : ""
                    }`}
                    style={{ background: AVATAR_COLORS[id].ink }}
                  />
                </button>
              ))}
            </div>

            <div role="tablist" aria-label="Picture" className="mt-4 flex gap-2">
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
                  className={`min-h-12 flex-1 rounded-full text-sm font-semibold transition active:scale-95 ${
                    tab === id ? "bg-accent text-black" : "bg-surface-2 text-text"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === "emblem" ? (
              <div className="mt-4 grid grid-cols-4 gap-2.5" style={{ color: ink }}>
                {EMBLEM_IDS.map((id) => {
                  const on = current.kind === "emblem" && current.emblem === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-label={EMBLEM_NAMES[id]}
                      aria-pressed={on}
                      onClick={() => pick({ kind: "emblem", emblem: id, color: current.color })}
                      className={`${tile(on)} aspect-square`}
                    >
                      <Emblem id={id} size={34} />
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="mt-4" style={{ color: ink }}>
                {/* The name's own first letter: what the picture was before
                    there was a choice, and still the default. */}
                <button
                  type="button"
                  aria-pressed={current.kind === "initial"}
                  onClick={() => pick({ kind: "initial", color: current.color })}
                  className={`${tile(current.kind === "initial")} min-h-12 w-full gap-3 px-4`}
                >
                  <span className="font-arabic text-xl leading-none font-bold">{initial}</span>
                  <span className="text-sm font-semibold text-text">Initial</span>
                </button>
                <div dir="rtl" className="mt-2.5 grid grid-cols-6 gap-2">
                  {ARABIC_LETTERS.map(({ letter }) => {
                    const on = current.kind === "arabic" && current.letter === letter;
                    return (
                      <button
                        key={letter}
                        type="button"
                        aria-label={letter}
                        aria-pressed={on}
                        onClick={() => pick({ kind: "arabic", letter, color: current.color })}
                        className={`${tile(on)} h-12 font-arabic text-2xl leading-none font-bold`}
                      >
                        {letter}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </BottomSheet>
      )}
    </>
  );
}
