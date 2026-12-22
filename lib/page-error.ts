import { screenEvent } from "@/lib/usage-events";

/**
 * What a page error is kept as: its text with everything about a person or a
 * recitation taken out, and the kind of screen (the owner, Dec 21 2026: "Yes,
 * save it", asked because 42 "Page error"s had been counted with nothing to
 * say what any of them was). Client-safe and pure; run on the phone before
 * anything is sent and again on the server before anything is kept, so an old
 * or altered phone can't put more in than this lets through.
 *
 * What has to go, and why:
 * - Addresses. An audio address is what someone was playing, and /friend/<id>
 *   or /c/<code> is a person. Layl's own script files stay, by file name:
 *   with the line and column they are what says where it broke.
 * - Anything in double or curly quotes: JSON errors quote what they choked on.
 *   Single quotes stay only round code ("evaluating 'a.b'").
 * - Letters outside Latin: a surah or a name, never an error message.
 * - Ids and codes, and long numbers.
 */
export const MAX_ERROR_LENGTH = 200;

const GONE = "…";

export function scrubError(raw: string): string {
  const files: string[] = [];
  return (
    raw
      .slice(0, 2000)
      // Layl's own files first, put aside so nothing below eats them. Bare
      // names too: that is how the phone has already written them.
      .replace(/(?:(?:https?:\/\/[^\s/"']+)?\/_next\/static\/[^\s"')]*?|(?<![\w/.~-]))([\w~.-]{10,40}\.js)(?:\?[^\s:"')]*)?((?::\d+){0,2})/g, (_, file: string, at: string) => {
        files.push(file + at);
        return `\u0001${String.fromCharCode(0xe000 + files.length - 1)}`;
      })
      .replace(/"[^"]*"|“[^”]*”|"[^"]*$/g, GONE)
      // An apostrophe ("can't") opens nothing.
      .replace(/(?<!\w)'([^']*)(?:'|$)/g, (all, inside: string) => (/^[\w$.()[\]?]{1,60}$/.test(inside) && !/\d{3}|[a-z]\d+[a-z]/i.test(inside) ? all : GONE))
      .replace(/\b[a-z][a-z+.-]*:\/\/\S+|\b(?:blob|data|mailto):\S+/gi, GONE)
      .replace(/(?:^|(?<=[\s(=@]))\/[^\s)]+/g, GONE)
      .replace(/\S+@\S+\.\S+/g, GONE)
      .replace(/[^\u0001\ue000-\uf8ff\x20-\x7e…]+/g, GONE)
      // An id is letters and digits together, or a code in halves (4NTZ-CEAN).
      .replace(/\b(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{6,}\b/gi, GONE)
      .replace(/\b[A-Z0-9]{4}-?[A-Z0-9]{4}\b/g, GONE)
      .replace(/\b\d{5,}\b/g, GONE)
      .replace(/\u0001([\ue000-\uf8ff])/g, (_, c: string) => files[c.charCodeAt(0) - 0xe000] ?? GONE)
      .replace(/[\u0001\ue000-\uf8ff]/g, "")
      .replace(/(?:…\s*){2,}/g, `${GONE} `)
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_ERROR_LENGTH)
  );
}

/** An error or a rejection's reason as one scrubbed line, with the first of Layl's own places in it. */
export function describeError(error: unknown): string {
  const e = error as { name?: unknown; message?: unknown; stack?: unknown } | null | undefined;
  const name = typeof e?.name === "string" ? e.name : "";
  // Anything that isn't an error could be somebody's data: say only its type.
  const message = typeof error === "string" ? error : typeof e?.message === "string" ? e.message : `not an error (${typeof error})`;
  const at = typeof e?.stack === "string" ? (/\/_next\/static\/[^\s"')]*?[\w~.-]+\.js:\d+(?::\d+)?/.exec(e.stack)?.[0] ?? "") : "";
  return scrubError(`${name && !message.startsWith(name) ? `${name}: ` : ""}${message.slice(0, 500)}${at ? ` @ ${at}` : ""}`);
}

/** The kind of screen a path is ("reciter"), never which: "other" where it isn't one that is counted. */
export function errorScreen(pathname: string): string {
  return screenEvent(pathname)?.slice("screen:".length) ?? "other";
}

/** One line of what broke, as the phone sends it. */
export type ErrorLine = { screen: string; text: string; n: number };
