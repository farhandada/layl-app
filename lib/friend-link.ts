import { formatInviteCode, handOutBase } from "@/lib/invite-code";

/** The link a person's friends add them by (app/f/[code]). Client-safe. */
export function friendLink(origin: string, code: string): string {
  return `${handOutBase(origin)}/f/${formatInviteCode(code)}`;
}

/**
 * The link as text. Opens with a sentence, never the link alone: iOS pastes
 * a text that parses as one link as that link (lib/invite-code.ts,
 * inviteMessage, on the invite that broke).
 */
export function friendMessage(link: string): string {
  return `Add me on Layl and see my streak and who I listen to most.\n${link}`;
}

/** What a friend sees, in one line: the words every way in shows before the tap. */
export const FRIENDS_SEE = "Friends see each other's streak, most listened reciters and On repeat";
