"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import { useAvatar, useRole } from "@/components/role-provider";
import { AVATAR_COLORS, defaultColor, type AvatarColor } from "@/lib/account-identity";

/**
 * The night sky's picture leans green. To lean it another way it is turned
 * round the colour wheel by this many degrees and kept this saturated, with
 * a faint glow of the colour itself behind the picture. Sand has no hue to
 * turn to, so its sky is nearly drained instead. Set by eye on
 * mockups/profile/colour-board.png (column 2, the owner's pick).
 */
const SKY: Record<AvatarColor, { turn: number; saturate: number }> = {
  green: { turn: 0, saturate: 1 },
  indigo: { turn: 75, saturate: 1 },
  gold: { turn: -115, saturate: 1.1 },
  sky: { turn: 42, saturate: 1 },
  sand: { turn: -115, saturate: 0.25 },
};

/**
 * The account screen in the colour of the person's own picture (the owner's
 * pick, 2 of mockups/profile/colour-board.png, Dec 14 2026: a gold letter
 * sat in a green glow over a green streak and green calendar days). Inside
 * this wrapper the accent *is* their colour, so the halo, the streak number
 * and the calendar follow it with no second set of classes, and the sky
 * (components/profile-sky.tsx) reads the two `--profile-sky-*` values. The
 * colour is handed down as `--profile-to`; each `.profile-ease` part of the
 * page eases its own accent to it (app/globals.css), the top first.
 *
 * Only this screen: sheets portal to the body and stay green, as does the
 * rest of the app. Read from the same state the picture is drawn from, so a
 * Save in the picker recolours the screen with the picture.
 */
export default function ProfileColour({
  className,
  page = true,
  color: given,
  children,
  ...rest
}: {
  className?: string;
  /**
   * Someone else's colour: a friend's profile is drawn in theirs
   * (app/(app)/friend/[id]/page.tsx). Left out, it is the viewer's own.
   */
  color?: AvatarColor;
  /** False for the loading screen, which is not yet the page (back-button.tsx reads `data-page`). */
  page?: boolean;
  children: ReactNode;
  role?: string;
  "aria-label"?: string;
}) {
  const [avatar] = useAvatar();
  const role = useRole();
  const color = given ?? avatar?.color ?? defaultColor(role);
  // A colour kept in the picker swells the halo once (the owner's pick, Dec
  // 14 2026: the change "seems too instant"). Counted here, while rendering,
  // so arriving on the screen is never a change; app/globals.css
  // (`profile-swell`) reads the count's parity to run the ring again.
  const [seen, setSeen] = useState(color);
  const [changes, setChanges] = useState(0);
  if (seen !== color) {
    setSeen(color);
    setChanges((n) => n + 1);
  }
  const { turn, saturate } = SKY[color];
  // Green is spelled out like the rest, so every value has an old one of the
  // same shape to ease from.
  const style = {
    "--profile-to": color === "green" ? "#34d399" : AVATAR_COLORS[color].ink,
    "--profile-sky-filter": `hue-rotate(${turn}deg) saturate(${saturate})`,
    "--profile-sky-glow": color === "green" ? 0 : 1,
  } as CSSProperties;
  return (
    <div
      {...rest}
      data-page={page ? "" : undefined}
      data-profile-colour={color}
      data-profile-changes={changes ? (changes % 2 ? "odd" : "even") : undefined}
      className={className}
      style={style}
    >
      {children}
    </div>
  );
}
