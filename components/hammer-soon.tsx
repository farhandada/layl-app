/**
 * "Available soon", struck by a hammer big enough to read as one.
 *
 * The owner, Nov 24 2026, on the 40px hammer that sat inside the old pill:
 * "I don't really like the hammer … make the hammer big and do a really cool
 * animation". It had read as a grey smudge (Nov 23: "not obvious it's a
 * hammer"), drawn tilted and tiny. This one is drawn upright as a claw
 * hammer — steel head, a flat striking face, a curved claw, a wooden handle
 * with a darker grip — and only turned by the animation.
 *
 * One 2.8s loop, all of it keyed to the same clock so it stays in step:
 * the hammer winds back, holds a beat, swings through and lands on the
 * pill's left edge, rebounds and settles; on contact sparks fly off the
 * point of impact, a ring flashes, and the pill is knocked a few pixels.
 *
 * Geometry: the hammer pivots at the bottom of its handle (22, 92). The
 * face's centre is 30 right and 66 up of the pivot, so at the 58° of the
 * strike it lands at (94, 82) — that is where the sparks start and where
 * the pill's left edge is placed (`hitX`, `hitY`, scaled by `size`).
 * Still for anyone who asks for less motion: the hammer rests against the
 * pill, nothing moves.
 */
// Angles off the point of impact, in degrees. None between -30 and 30:
// those fly into the pill, which is drawn over them.
const SPARKS = [-168, -142, -116, -90, -64, -40, 146, 172];

export default function HammerSoon({ size = 76 }: { size?: number }) {
  const scale = size / 100;
  const hitX = 94 * scale;
  const hitY = 82 * scale;
  const pillHeight = 40;
  return (
    <div
      className="relative"
      style={{ height: Math.max(size, hitY + pillHeight / 2) + 4, paddingLeft: 18 * scale }}
      role="img"
      aria-label="Available soon"
    >
      <svg
        aria-hidden
        width={size}
        height={size}
        viewBox="0 0 100 100"
        className="absolute top-0 overflow-visible"
        style={{ left: 18 * scale }}
      >
        <circle cx="94" cy="82" r="9" fill="none" stroke="#ffd166" strokeWidth="3" className="hs-ring" />
        {SPARKS.map((a, i) => (
          <g key={a} transform={`rotate(${a} 94 82)`}>
            <line
              x1="101"
              y1="82"
              x2={i % 2 ? 111 : 115}
              y2="82"
              stroke={i % 3 === 0 ? "#fff3c4" : "#ffd166"}
              strokeWidth="3.5"
              strokeLinecap="round"
              className="hs-spark"
            />
          </g>
        ))}
        <g className="hs-swing">
          {/* Handle: wood, then a darker grip. */}
          <rect x="18" y="30" width="9" height="64" rx="4.5" fill="#c68a52" />
          <rect x="18" y="66" width="9" height="28" rx="4.5" fill="#8b5a33" />
          <rect x="20" y="33" width="2" height="30" rx="1" fill="#e0a872" opacity="0.7" />
          {/* Claw, curling back from the head. */}
          <path d="M14 19 C6 20 1 27 0 38 C0 40 2.5 40.5 3.5 38.5 C6 31 9.5 28 14 27 Z" fill="#aeb9c5" />
          {/* Head, and the flat face that strikes. */}
          <rect x="12" y="17" width="34" height="13" rx="3" fill="#dfe6ee" />
          <rect x="12" y="17" width="34" height="4" rx="2" fill="#f4f7fa" />
          <rect x="44" y="14.5" width="9" height="18" rx="2.5" fill="#c3ccd6" />
          <rect x="51" y="15" width="3.5" height="17" rx="1.5" fill="#8d9aa8" />
        </g>
      </svg>
      <span
        className="hs-pill absolute flex items-center rounded-full bg-surface-2 px-4 text-[15px] font-bold whitespace-nowrap text-text"
        style={{ left: 18 * scale + hitX + 2, top: hitY - pillHeight / 2, height: pillHeight }}
      >
        Available soon
      </span>
    </div>
  );
}
