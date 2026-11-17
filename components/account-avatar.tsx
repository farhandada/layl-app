import PrefetchLink from "@/components/prefetch-link";
import { User } from "lucide-react";

/**
 * The account's picture, and the way into the account screen from the top
 * left of Home and Library — where Spotify puts it.
 *
 * There is no name to draw: this is one shared test account until real
 * accounts exist (see app/(app)/account/page.tsx), and an initial for a name
 * nobody chose would be a label made up. A silhouette on the accent says
 * "you" without claiming who.
 */
export function AccountPicture({ size }: { size: number }) {
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-accent to-accent-soft text-black"
      style={{ width: size, height: size }}
    >
      <User size={Math.round(size * 0.5)} strokeWidth={2.25} />
    </span>
  );
}

/** A 32px picture inside a 48px target, pulled left so the picture sits on the page margin. */
export default function AccountAvatar() {
  return (
    <PrefetchLink
      href="/account"
      aria-label="Account"
      className="-m-2 flex h-12 w-12 shrink-0 items-center justify-center rounded-full"
    >
      <AccountPicture size={32} />
    </PrefetchLink>
  );
}
