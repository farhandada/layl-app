import type { EmblemId } from "@/lib/account-identity";

/**
 * The pictures an account can choose instead of a letter (the owner's ask,
 * Nov 2026, over photos and over drawn figures of a brother and a sister).
 * None of them is a person, so nobody has to pick which figure they are.
 *
 * This is the second set, and the owner's own: shown 129 drawings over four
 * rounds, they kept three of the first eight (crescent, lantern, book), added
 * the mosque, the prayer mat and the arch, and took the full moon, star, dome,
 * pattern and waves out. What they kept is one plain object each, Islamic,
 * drawn solid. Busier drawings (a lantern hanging off a crescent, a mosque
 * inside one) and small scenes in their own colours were all turned down.
 *
 * One 24-unit box each, drawn in the current colour, so the same file serves
 * the 32px picture on Home and the 112px one on the account screen. Holes are
 * cut with even-odd fills rather than painted in the background colour, which
 * differs between the circle and the picker's tiles. A picture is a list of
 * paths because even-odd turns any overlap into a hole: parts that must
 * overlap to leave no seam (the mosque's finial into its dome, the mat's
 * fringe into the mat) are paths of their own.
 */
const PATHS: Record<EmblemId, string[]> = {
  crescent: ["M12.6 2.6a9.5 9.5 0 1 0 8.8 12.9 7.6 7.6 0 0 1-8.8-12.9Z"],
  lantern: [
    "M12 1.6a1.5 1.5 0 1 0 0 3 1.5 1.5 0 1 0 0-3Z M12 2.5a.6.6 0 1 0 0 1.2.6.6 0 1 0 0-1.2Z M7.6 7.4 12 4.6l4.4 2.8Z M7.8 8.2h8.4l1.5 5-1.9 5.4H8.2l-1.9-5.4Z M12 10c1.7 1.2 2.3 2.5 2.3 3.8v2.9H9.7v-2.9c0-1.3.6-2.6 2.3-3.8Z M8.6 19.4h6.8v1.3a.8.8 0 0 1-.8.8H9.4a.8.8 0 0 1-.8-.8Z",
  ],
  book: [
    "M12 6.3c-2.1-1.5-4.9-2-8.5-1.7v13.2c3.600-.3 6.400.2 8.500 1.700 2.100-1.500 4.900-2 8.500-1.700V4.600c-3.600-.3-6.400.2-8.500 1.700Z M11.55 7.7h.9v10.300h-.9Z",
  ],
  mosque: [
    // The dome, the two minarets with their caps, and the hall. The door is a
    // notch in the hall's own outline, not a hole: a hole that shares the
    // bottom edge leaves a hairline of ink under it.
    "M7.2 14.6c0-3.800 3.300-5 4.800-7.400 1.500 2.400 4.800 3.600 4.800 7.400Z M2.4 9h2.200v12.500H2.400Z M2.400 8.400 3.500 5.600l1.100 2.800Z M19.400 9h2.200v12.500h-2.200Z M19.400 8.400 20.500 5.600l1.100 2.800Z M5.500 15.300h13v6.200h-5v-2.900a1.500 1.500 0 0 0-3 0v2.900h-5Z M7.850 17a.65.65 0 0 1 .65.65v1a.65.65 0 0 1-1.300 0v-1a.65.65 0 0 1 .65-.65Z M16.150 17a.65.65 0 0 1 .65.65v1a.65.65 0 0 1-1.300 0v-1a.65.65 0 0 1 .65-.65Z",
    "M11.400 4.600a.6.6 0 0 1 1.200 0v3h-1.200Z",
  ],
  mat: [
    "M7 4h10a.8.8 0 0 1 .8.8v14.400a.8.8 0 0 1-.8.8H7a.8.8 0 0 1-.8-.8V4.800A.8.8 0 0 1 7 4Z M9 17.600v-6.800c0-1.900 1.700-2.700 3-4.200 1.300 1.500 3 2.300 3 4.200v6.800Z",
    // The fringe, top and bottom, each strand running a little into the mat.
    [7.5, 10.5, 13.5, 16.5]
      .map((x) => `M${x - 0.55} 4.4V2.200a.55.55 0 0 1 1.100 0v2.200Z M${x - 0.55} 19.600v2.200a.55.55 0 0 0 1.100 0v-2.200Z`)
      .join(" "),
  ],
  // One outline, open at the foot, for the same reason as the mosque's door.
  arch: [
    "M4.800 21.800V11.200c0-4.400 4.200-6.200 7.200-9.400 3 3.200 7.200 5 7.200 9.400v10.600h-3.600v-9.900c0-2.500-2-3.600-3.600-5.300-1.600 1.700-3.600 2.800-3.600 5.300v9.900Z",
  ],
};

export default function Emblem({ id, size }: { id: EmblemId; size: number }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" width={size} height={size} fill="currentColor" fillRule="evenodd" clipRule="evenodd">
      {PATHS[id].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
