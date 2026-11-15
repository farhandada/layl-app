import Link from "next/link";
import type { ComponentProps } from "react";

/**
 * A link that fetches the page behind it, not just its skeleton, as soon as a
 * finger lands on it.
 *
 * Next prefetches a `force-dynamic` route only as far as its loading boundary,
 * which for every browse page here is the whole of the content — so an
 * ordinary link warms the skeleton you were already going to see and none of
 * what you actually came for. `unstable_dynamicOnHover` upgrades that to the
 * real thing on `touchstart`, a tap's worth of head start ahead of the
 * navigation.
 *
 * It lives in its own file because of that `unstable_` prefix: the prop is
 * expected to be renamed or absorbed into `prefetch` in a later Next, and a
 * prop that silently stops meaning anything is not the kind of thing to have
 * spread across seven call sites. `experimental.dynamicOnHover` in
 * next.config.ts gates it, and both halves are required.
 *
 * Deliberately not applied to every link in the app. A full prefetch is a real
 * server render on a quarter of a vCPU, so it is worth spending where a tap is
 * all but certain and the destination is expensive — the tab bar, a reciter,
 * a collection. Not on an empty state's call to action.
 */
/*
 * Spread from a variable rather than written as a prop, because the published
 * type for `next/link` is the Pages Router's and does not list this one. The
 * component that actually renders in the App Router does: the compiler aliases
 * `next/link` to `next/dist/client/app-dir/link`, which reads the prop and
 * whose own types declare it. Spreading keeps every other prop fully checked
 * instead of casting the lot to `any`.
 */
const upgradeOnTouch = { unstable_dynamicOnHover: true };

export default function PrefetchLink(props: ComponentProps<typeof Link>) {
  return <Link {...props} {...upgradeOnTouch} />;
}
