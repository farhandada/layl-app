/**
 * Who the phone's Now Playing tile is about: the Dynamic Island, the lock
 * screen, Control Centre. There is one per page, whichever element sounds.
 *
 * The player (components/player-provider.tsx) owns it by default. Discover
 * plays through elements of its own, and until Nov 2026 said nothing here,
 * so while a passage played the island went on showing the last recitation
 * the player had held: another reciter's picture over a voice that wasn't
 * his, with a pause button that paused nothing. The owner sent the
 * screenshot. So the feed holds the tile while its passage is the sound,
 * and gives it back when the player starts or the feed is left.
 *
 * Not hidden, as a reel's is in Instagram. The web's way to hide it is
 * `navigator.audioSession.type = "ambient"`, and ambient audio is silenced
 * by the phone's silent switch and plays over other apps' music. The owner's
 * phone is on silent in that same screenshot.
 *
 * Kept out of React: the feed says so on every swipe, and state in the
 * player's provider would re-render everything that reads the player.
 */

export type NowPlayingGuest = {
  title: string;
  artist: string;
  album: string;
  artworkUrl: string | null | undefined;
  playing: boolean;
  /** The passage's length and how far in, in seconds. */
  duration: number;
  position: number;
  onPlay: () => void;
  onPause: () => void;
};

/** Sent when the guest lets go, for the player to write its own again. */
export const NOW_PLAYING_RELEASED = "layl:now-playing-released";

let held = false;
let shown = "";

const session = () => (typeof navigator !== "undefined" && "mediaSession" in navigator ? navigator.mediaSession : null);

/** Whether something other than the player holds the tile. */
export function nowPlayingHeld(): boolean {
  return held;
}

/**
 * One square, always, from an address iOS can actually fetch.
 *
 * iOS draws the Now Playing tile at whatever shape its artwork arrives in,
 * and fetches it with no cookies. So the artwork is neither the stored
 * photograph (any shape, behind the password gate) nor anything built here:
 * the server hands each track a signed /api/artwork address that returns a
 * 512px square JPEG and needs no session — see lib/artwork-url.ts. Only a
 * queue saved before these addresses existed, or initials the server can't
 * draw, gets the app's own icon instead of the grey placeholder iOS would
 * otherwise draw.
 *
 * Absolute URLs, and a `type` that is true: iOS silently falls back to its
 * generic icon for a relative src or a type the bytes don't match.
 */
export function nowPlayingArtwork(artworkUrl: string | null | undefined): MediaImage[] {
  const edge = "512x512";
  return artworkUrl
    ? [{ src: new URL(artworkUrl, window.location.origin).href, sizes: edge, type: "image/jpeg" }]
    : [{ src: new URL("/icons/icon-512.png", window.location.origin).href, sizes: edge, type: "image/png" }];
}

export function holdNowPlaying(g: NowPlayingGuest): void {
  const ms = session();
  if (!ms) return;
  held = true;
  const key = `${g.title}|${g.artist}|${g.artworkUrl ?? ""}`;
  if (key !== shown) {
    shown = key;
    ms.metadata = new MediaMetadata({
      title: g.title,
      artist: g.artist,
      album: g.album,
      artwork: nowPlayingArtwork(g.artworkUrl),
    });
  }
  // A passage has no previous or next and is dragged on its own line; the
  // explicit nulls are what keep Safari's own ±10s buttons off.
  const handlers: [MediaSessionAction, MediaSessionActionHandler | null][] = [
    ["play", g.onPlay],
    ["pause", g.onPause],
    ["previoustrack", null],
    ["nexttrack", null],
    ["seekto", null],
    ["seekbackward", null],
    ["seekforward", null],
  ];
  for (const [action, handler] of handlers) {
    try {
      ms.setActionHandler(action, handler);
    } catch {
      // Not every browser implements every action.
    }
  }
  ms.playbackState = g.playing ? "playing" : "paused";
  try {
    if (g.duration > 0) {
      ms.setPositionState?.({
        duration: g.duration,
        position: Math.min(Math.max(g.position, 0), g.duration),
        playbackRate: 1,
      });
    }
  } catch {
    /* Safari throws if position briefly exceeds duration. */
  }
}

export function releaseNowPlaying(): void {
  if (!held) return;
  held = false;
  shown = "";
  window.dispatchEvent(new Event(NOW_PLAYING_RELEASED));
}
