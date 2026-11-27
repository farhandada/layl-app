/** Drawn by the surah page and by its placeholder, so arriving changes nothing. */
/**
 * Home's night card as a sky behind the header: the same two blues, rising
 * out of the page's own colour at the top and fading back into it, so the
 * list under it is on the app's ground. It starts from the page's colour
 * because the status bar above is drawn in it: a sky that began blue ended
 * in a hard line under the clock (seen in the Simulator). A few faint stars,
 * kept off the Back button, the name and the pill, where one reads as a
 * stray dot.
 */
export default function KahfSky() {
  const stars: [number, number, number][] = [
    [120, 56, 0.8],
    [340, 40, 0.9],
    [60, 150, 0.6],
    [362, 160, 0.6],
    [318, 236, 0.5],
    [40, 228, 0.5],
  ];
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-x-0 top-0 h-[460px] bg-[linear-gradient(180deg,var(--color-bg)_0%,#0c1e33_24%,#0a1524_62%,var(--color-bg)_100%)]"
    >
      <svg viewBox="0 0 393 460" preserveAspectRatio="xMidYMin slice" className="h-full w-full">
        {stars.map(([x, y, r]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill="#fff" opacity={0.3 + r * 0.3} />
        ))}
      </svg>
    </div>
  );
}
