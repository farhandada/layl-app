/**
 * The five pictures in the tab bar, each as an outline (at rest) and a solid
 * (the tab you are on). The owner's pick, Dec 4 2026 — option 1 of three in
 * mockups/tab-bar: the bar had been stock outlines that only turned green,
 * and colour alone was a weak mark of where you are. Add had been an upload
 * tray, which reads as Share on an iPhone; it is a plus.
 *
 * Drawn in the current colour on a 24-unit box. A solid keeps the outline's
 * stroke so both are the same size and nothing shifts when a tab is chosen.
 */
export type TabIconId = "home" | "search" | "discover" | "library" | "add";

const HOUSE =
  "M4.5 10.6 12 4l7.5 6.6V19a1.5 1.5 0 0 1-1.5 1.5h-3.500V15a1 1 0 0 0-1-1h-3a1 1 0 0 0-1 1v5.500H6A1.500 1.500 0 0 1 4.500 19Z";
const TILE = "M8.5 3.5h7a5 5 0 0 1 5 5v7a5 5 0 0 1-5 5h-7a5 5 0 0 1-5-5v-7a5 5 0 0 1 5-5Z";
const LINE = {
  fill: "none",
  stroke: "currentColor",
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

const REST: Record<TabIconId, React.ReactNode> = {
  home: <path d={HOUSE} {...LINE} strokeWidth={1.8} />,
  search: (
    <g {...LINE} strokeWidth={1.8}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </g>
  ),
  discover: (
    <g {...LINE} strokeWidth={1.8}>
      <path d={TILE} />
      <path d="M10 8.4v7.2l6-3.600Z" />
    </g>
  ),
  library: (
    <g {...LINE} strokeWidth={1.8}>
      <path d="M5 4.5v15M10 4.500v15M14.600 5.400l4.600 14" />
    </g>
  ),
  add: (
    <g {...LINE} strokeWidth={1.8}>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M12 8.2v7.600M8.200 12h7.600" />
    </g>
  ),
};

const ON: Record<TabIconId, React.ReactNode> = {
  home: <path d={HOUSE} fill="currentColor" stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round" />,
  // A magnifier has nothing to fill but its glass: heavier, and the glass tinted.
  search: (
    <g {...LINE} strokeWidth={2.8}>
      <circle cx="11" cy="11" r="6.2" fill="currentColor" fillOpacity={0.28} />
      <path d="m16.200 16.200 4.200 4.200" />
    </g>
  ),
  // The play mark and the plus are holes (even-odd), not paint in the bar's
  // colour: the bar is see-through over the page, the sidebar another colour.
  discover: (
    <path
      d={`${TILE} M9.500 7.600v8.800l7.400-4.400Z`}
      fill="currentColor"
      fillRule="evenodd"
      clipRule="evenodd"
      stroke="currentColor"
      strokeWidth={1.2}
      strokeLinejoin="round"
    />
  ),
  library: (
    <g {...LINE} strokeWidth={3}>
      <path d="M5 4.800v14.400M10.200 4.800v14.400M15 5.800l4.200 13" />
    </g>
  ),
  add: (
    <path
      d="M12 2.500a9.500 9.500 0 1 0 0 19 9.500 9.500 0 0 0 0-19Z M10.900 8a1.100 1.100 0 0 1 2.200 0v2.900H16a1.100 1.100 0 0 1 0 2.200h-2.900V16a1.100 1.100 0 0 1-2.200 0v-2.900H8a1.100 1.100 0 0 1 0-2.200h2.900Z"
      fill="currentColor"
      fillRule="evenodd"
      clipRule="evenodd"
    />
  ),
};

export default function TabIcon({ id, on, size }: { id: TabIconId; on: boolean; size: number }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" width={size} height={size}>
      {on ? ON[id] : REST[id]}
    </svg>
  );
}
