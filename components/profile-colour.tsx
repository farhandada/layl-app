"use client";

import type { CSSProperties, ReactNode } from "react";
import { useAvatar, useRole } from "@/components/role-provider";
import { AVATAR_COLORS, defaultColor, type AvatarColor } from "@/lib/account-identity";

/**
 * The night sky's picture leans green. To lean it another way it is turned
 * round the colour wheel by this many degrees and kept this saturated, with
 * a faint glow of the colour itself behind the picture. Sand has no hue to
 * turn to, so its sky is nearly drained instead. Set by eye on
 * mockups/profile/colour-board.png (column 2, the owner's pick).
 */
const SKY: Record<Exclude<AvatarColor, "green">, { turn: number; saturate: number }> = {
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
 * (components/profile-sky.tsx) reads the two `--profile-sky-*` values.
 *
 * Only this screen: sheets portal to the body and stay green, as does the
 * rest of the app. Read from the same state the picture is drawn from, so a
 * Save in the picker recolours the screen with the picture.
 */
export default function ProfileColour({ className, children }: { className?: string; children: ReactNode }) {
  const [avatar] = useAvatar();
  const role = useRole();
  const color = avatar?.color ?? defaultColor(role);
  let style: CSSProperties | undefined;
  if (color !== "green") {
    const { ink } = AVATAR_COLORS[color];
    const { turn, saturate } = SKY[color];
    style = {
      "--color-accent": ink,
      "--profile-sky-filter": `hue-rotate(${turn}deg) saturate(${saturate})`,
      "--profile-sky-glow": `radial-gradient(70% 60% at 50% 48%, color-mix(in srgb, ${ink} 16%, transparent), transparent 70%)`,
    } as CSSProperties;
  }
  return (
    <div data-page data-profile-colour={color} className={className} style={style}>
      {children}
    </div>
  );
}
