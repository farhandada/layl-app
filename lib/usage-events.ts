/**
 * Every event Layl counts, and nothing else (the owner, Dec 9 2026: see what
 * people tap "in general", never anyone's own). Client-safe. A name not on
 * this list is dropped by the server, so no free text — a search, a name, a
 * recitation — can ever be stored as an event.
 *
 * Out on purpose, by the standing rule (CLAUDE.md, "The owner reads no one's
 * listening"): plays, what was played, how long, time of day. Nothing here
 * says what anyone listened to; Discover's swipes and the player's own
 * buttons are counted as taps, never with the passage or recitation.
 *
 * Grouped as the Usage screen draws them (app/(app)/account/usage).
 */
export type UsageGroup = "Setup" | "Screens" | "Features" | "Problems" | "Speed";

export const USAGE_EVENTS = {
  // Setup, in the order a new person meets it. Join and sign-in are counted
  // on the server, the rest by the phone.
  "join:page": { group: "Setup", label: "Invite link opened" },
  "join:done": { group: "Setup", label: "Joined" },
  "setup:welcome": { group: "Setup", label: "Welcome shown" },
  "setup:install": { group: "Setup", label: "Add to Home Screen step" },
  "setup:tour": { group: "Setup", label: "Tour" },
  "setup:picture": { group: "Setup", label: "Picture step" },
  "setup:reciters": { group: "Setup", label: "Reciters step" },
  "setup:setup": { group: "Setup", label: "Reminders step" },
  "setup:done": { group: "Setup", label: "Finished setup" },
  "reminders:on": { group: "Setup", label: "Turned reminders on" },
  "signin:ok": { group: "Setup", label: "Signed in with a code" },

  // Where people go. A reciter's or surah's page is counted as the kind of
  // page, never which one.
  "open:app": { group: "Screens", label: "Opened, Home Screen app" },
  "open:browser": { group: "Screens", label: "Opened, in a browser" },
  "screen:home": { group: "Screens", label: "Home" },
  "screen:search": { group: "Screens", label: "Search" },
  "screen:discover": { group: "Screens", label: "Discover" },
  "screen:library": { group: "Screens", label: "Library" },
  "screen:add": { group: "Screens", label: "Add" },
  "screen:account": { group: "Screens", label: "Profile" },
  "screen:settings": { group: "Screens", label: "Settings" },
  "screen:history": { group: "Screens", label: "History" },
  "screen:reciter": { group: "Screens", label: "A reciter's page" },
  "screen:reciters": { group: "Screens", label: "All reciters" },
  "screen:surah": { group: "Screens", label: "A surah's page" },
  "screen:playlist": { group: "Screens", label: "A playlist" },
  "screen:favorites": { group: "Screens", label: "Liked" },
  "screen:downloaded": { group: "Screens", label: "Downloaded" },
  "screen:circle": { group: "Screens", label: "A circle" },
  "screen:privacy": { group: "Screens", label: "Privacy" },
  "screen:notifications": { group: "Screens", label: "Notification settings" },

  // Features: a tap on the control, never what it was used on.
  "tap:player": { group: "Features", label: "Opened the full player" },
  "tap:follow": { group: "Features", label: "Opened Follow along" },
  "tap:word-by-word": { group: "Features", label: "Switched Word by word" },
  "sheet:timer": { group: "Features", label: "Opened Timer" },
  "sheet:text": { group: "Features", label: "Opened Text size" },
  "sheet:repeat": { group: "Features", label: "Opened Repeat" },
  "sheet:track-menu": { group: "Features", label: "Opened a recitation's menu" },
  "menu:queue": { group: "Features", label: "Add to queue" },
  "menu:download": { group: "Features", label: "Download" },
  "menu:playlist": { group: "Features", label: "Add to playlist" },
  "menu:reciter": { group: "Features", label: "Go to reciter" },
  "sheet:credits": { group: "Features", label: "Opened Credits" },
  "credits:original": { group: "Features", label: "Opened an original" },
  "credits:claim": { group: "Features", label: "Opened Is this yours?" },
  "credits:player": { group: "Features", label: "Opened an original from the player" },
  "credits:discover": { group: "Features", label: "Opened an original from Discover" },
  "sheet:streak": { group: "Features", label: "Opened Streak" },
  "sheet:circles": { group: "Features", label: "Opened Circles" },
  "sheet:picture": { group: "Features", label: "Opened Profile picture" },
  "sheet:most-listened": { group: "Features", label: "Opened Most listened" },
  "sheet:on-repeat": { group: "Features", label: "Opened On repeat" },
  "sheet:day": { group: "Features", label: "Opened a day on the calendar" },
  "sheet:suggest": { group: "Features", label: "Opened Suggest a feature" },
  "search:typed": { group: "Features", label: "Searched" },
  "search:empty": { group: "Features", label: "Search found nothing" },
  "discover:swipe": { group: "Features", label: "Swiped in Discover" },
  "discover:auto-on": { group: "Features", label: "Auto scroll on" },
  "discover:auto-off": { group: "Features", label: "Auto scroll off" },

  // What went wrong, counted so a broken step shows up without asking anyone.
  "join:bad-name": { group: "Problems", label: "Join: name refused" },
  "join:full": { group: "Problems", label: "Join: link full" },
  "signin:fail": { group: "Problems", label: "Wrong sign-in code" },
  "error:page": { group: "Problems", label: "Page error" },
  "error:audio": { group: "Problems", label: "Audio couldn't play" },

  // How long the first screen took to load (navigation start to load).
  "load:fast": { group: "Speed", label: "Loaded under 1s" },
  "load:ok": { group: "Speed", label: "Loaded in 1–3s" },
  "load:slow": { group: "Speed", label: "Loaded over 3s" },
  // Which part of a slow one took longest (`slowPart`).
  "slow:answer": { group: "Speed", label: "Slow: first answer" },
  "slow:files": { group: "Speed", label: "Slow: page and scripts" },
  "slow:pictures": { group: "Speed", label: "Slow: pictures" },
} as const satisfies Record<string, { group: UsageGroup; label: string }>;

export type UsageEvent = keyof typeof USAGE_EVENTS;

export function isUsageEvent(name: unknown): name is UsageEvent {
  return typeof name === "string" && Object.hasOwn(USAGE_EVENTS, name);
}

/**
 * The screen a path is, by kind: "/reciter/abc" is "screen:reciter", never
 * which reciter. Null for anything not counted.
 */
export function screenEvent(pathname: string): UsageEvent | null {
  const [a = "", b = ""] = pathname.split("/").filter(Boolean);
  let name: string;
  if (!a) name = "home";
  else if (a === "account") name = b ? b : "account";
  else if (a === "library" && b === "favorites") name = "favorites";
  else if (a === "library" && b === "downloaded") name = "downloaded";
  else if (a === "library" && b) name = "playlist";
  else if (a === "circles" && b) name = "circle";
  else name = a;
  const event = `screen:${name}`;
  return isUsageEvent(event) ? event : null;
}

/**
 * What a slow load spent longest on: waiting for the first byte (the phone
 * waking, its network, the server, a sleeping database), the page and its
 * scripts, or the pictures after them. Added Dec 21 2026, when 53 of 242
 * loads had been over 3s and nothing said where the time went.
 */
export function slowPart(nav: { responseStart: number; domContentLoadedEventEnd: number; loadEventEnd: number }): UsageEvent {
  const parts: [UsageEvent, number][] = [
    ["slow:answer", nav.responseStart],
    ["slow:files", nav.domContentLoadedEventEnd - nav.responseStart],
    ["slow:pictures", nav.loadEventEnd - nav.domContentLoadedEventEnd],
  ];
  return parts.reduce((a, b) => (b[1] > a[1] ? b : a))[0];
}

/** The day a count belongs to: the owner's day (Dallas), as YYYY-MM-DD. */
export function usageDay(at = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(at);
}
