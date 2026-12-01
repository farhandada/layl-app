/**
 * A thin arc turning around the play button while a recitation loads
 * (`buffering` from the player). Shows only after 350ms (app/globals.css), so
 * a start that sounds at once never draws it; on 5G a tap that sat silent for
 * seconds said nothing at all before (Doherty threshold, Dec 1 2026).
 */
export default function WaitRing({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={`wait-ring ${className}`} aria-hidden>
      <circle cx="50" cy="50" r="47" fill="none" stroke="currentColor" strokeOpacity="0.18" strokeWidth="3" />
      <circle cx="50" cy="50" r="47" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeDasharray="70 226" />
    </svg>
  );
}
