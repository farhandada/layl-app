/**
 * The name a new playlist is offered: the next free "My Playlist #N".
 *
 * Numbered from the highest that exists rather than from the count, so
 * deleting #2 of three doesn't hand out a name already in use.
 *
 * Shared by the two places that need it to agree. The sheet that asks for a
 * name shows this one already typed in, so "Create" without typing makes
 * exactly what the box says; and the server falls back to it when a request
 * carries no name at all, so two quick requests can't both decide they're #3.
 * No imports, so the browser can use it.
 */
export const DEFAULT_PLAYLIST_PREFIX = "My Playlist #";

export function nextPlaylistName(existing: readonly string[]): string {
  let highest = 0;
  for (const name of existing) {
    if (!name.startsWith(DEFAULT_PLAYLIST_PREFIX)) continue;
    const n = Number(name.slice(DEFAULT_PLAYLIST_PREFIX.length));
    if (Number.isInteger(n) && n > highest) highest = n;
  }
  return `${DEFAULT_PLAYLIST_PREFIX}${highest + 1}`;
}
