import type { EmblemId } from "@/lib/account-identity";

/**
 * The pictures an account can choose instead of a letter (the owner's ask,
 * Nov 2026, over photos and over drawn figures of a brother and a sister).
 * Night, water, light and the book: things the app already draws or is about,
 * and none of them a person, so nobody has to pick which figure they are.
 *
 * One 24-unit box each, drawn in the current colour, so the same file serves
 * the 32px picture on Home and the 112px one on the account screen. Holes are
 * cut with even-odd fills rather than painted in the background colour, which
 * differs between the circle and the picker's tiles.
 */
const FILLED: Record<Exclude<EmblemId, "waves">, string> = {
  crescent: "M12.6 2.6a9.5 9.5 0 1 0 8.8 12.9 7.6 7.6 0 0 1-8.8-12.9Z",
  moon:
    "M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 1 0 0-19Z M8.4 7.6a1.9 1.9 0 1 0 0 3.8 1.9 1.9 0 1 0 0-3.8Z M15 11.4a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5Z M14.3 5.8a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 1 0 0-2.2Z M8.8 14.6a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 1 0 0-2.4Z",
  star: "M12.00 3.00L14.41 9.28L21.13 9.63L15.90 13.87L17.64 20.37L12.00 16.70L6.36 20.37L8.10 13.87L2.87 9.63L9.59 9.28Z",
  lantern:
    "M12 1.6a1.5 1.5 0 1 0 0 3 1.5 1.5 0 1 0 0-3Z M12 2.5a.6.6 0 1 0 0 1.2.6.6 0 1 0 0-1.2Z M7.6 7.4 12 4.6l4.4 2.8Z M7.8 8.2h8.4l1.5 5-1.9 5.4H8.2l-1.9-5.4Z M12 10c1.7 1.2 2.3 2.5 2.3 3.8v2.9H9.7v-2.9c0-1.3.6-2.6 2.3-3.800Z M8.6 19.4h6.800v1.3a.8.8 0 0 1-.8.8H9.4a.8.8 0 0 1-.8-.8Z",
  dome:
    "M11.55 1.6h.9v2.7h-.9Z M12 4.2c.4 2.300 6 3.900 6 8.900 0 1.300-.4 2.500-1.100 3.400H7.100c-.700-.900-1.100-2.100-1.100-3.400 0-5 5.600-6.600 6-8.900Z M4.800 17.400h14.400v1.700H4.800Z M6.200 19.900h11.600v1.700H6.200Z",
  // An eight-point star with a smaller one cut from it. A round hole read as a
  // gear at 32px.
  pattern: "M12.0 2.1L14.9 5.0L19.0 5.0L19.0 9.1L21.9 12.0L19.0 14.9L19.0 19.0L14.9 19.0L12.0 21.9L9.1 19.0L5.0 19.0L5.0 14.9L2.1 12.0L5.0 9.1L5.0 5.0L9.1 5.0Z M12.00 7.45L13.33 8.78L15.22 8.78L15.22 10.67L16.55 12.00L15.22 13.33L15.22 15.22L13.33 15.22L12.00 16.55L10.67 15.22L8.78 15.22L8.78 13.33L7.45 12.00L8.78 10.67L8.78 8.78L10.67 8.78Z",
  book:
    "M12 6.300c-2.100-1.500-4.900-2-8.500-1.700v13.200c3.600-.3 6.400.2 8.500 1.700 2.100-1.500 4.900-2 8.500-1.700V4.600c-3.600-.3-6.400.2-8.500 1.700Z M11.550 7.700h.9v10.300h-.9Z",
};

export default function Emblem({ id, size }: { id: EmblemId; size: number }) {
  if (id === "waves") {
    return (
      <svg aria-hidden viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
        <path d="M2.800 7.800c2.300-1.900 4.300-1.900 6.100 0s3.800 1.900 6.100 0 4.300-1.900 6.200 0" />
        <path d="M2.800 12.500c2.300-1.900 4.300-1.900 6.100 0s3.800 1.900 6.100 0 4.300-1.900 6.200 0" />
        <path d="M2.800 17.200c2.300-1.900 4.300-1.900 6.100 0s3.800 1.900 6.100 0 4.300-1.900 6.200 0" />
      </svg>
    );
  }
  return (
    <svg aria-hidden viewBox="0 0 24 24" width={size} height={size} fill="currentColor" fillRule="evenodd" clipRule="evenodd">
      <path d={FILLED[id]} />
    </svg>
  );
}
