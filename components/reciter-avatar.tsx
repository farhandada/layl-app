import { avatarColor, initials } from "@/lib/avatar";

/**
 * A reciter's picture, with an automatic fallback.
 *
 * When `src` is set it renders that image. Otherwise it draws a deterministic
 * initials avatar — same colour for the same name, every time. Pure, so this
 * renders on the server without a hydration mismatch.
 *
 * Sizing and shape come from `className` (e.g. "h-11 w-11 rounded-full").
 */
export default function ReciterAvatar({
  name,
  src,
  className = "",
}: {
  name: string;
  src?: string | null;
  className?: string;
}) {
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt="" className={`object-cover ${className}`} />
    );
  }

  return (
    <svg
      viewBox="0 0 100 100"
      role="img"
      aria-label={name}
      className={className}
      // Guards against a parent flex container squashing it.
      preserveAspectRatio="xMidYMid slice"
    >
      <rect width="100" height="100" fill={avatarColor(name)} />
      <text
        x="50"
        y="50"
        textAnchor="middle"
        dominantBaseline="central"
        fontSize="40"
        fontWeight="600"
        letterSpacing="1"
        fill="#09090b"
        fontFamily="ui-sans-serif, system-ui, sans-serif"
      >
        {initials(name)}
      </text>
    </svg>
  );
}
