/**
 * Who is told, once, in the app, that a circle's link now lets a friend onto
 * Layl (app/c/[code], the owner's change of Dec 14 2026). The owner's ask,
 * Dec 15 2026: one tester wrote in Feedback "I want to add friends on here",
 * and the owner wanted him shown the answer the next time he opens Layl.
 *
 * A list of accounts rather than everyone: it answers one person's note.
 * Seen is kept on that phone (components/circle-news.tsx), not in a table,
 * so nothing records when he opened it. Add an id to tell someone else;
 * empty the list once it has been seen.
 */
export const CIRCLE_NEWS_FOR: readonly string[] = ["cmxh3252y000421o7tfezrgft"];

/** The phone's note that the message was shown, so it never comes back. */
export const CIRCLE_NEWS_SEEN_KEY = "layl:circle-news-seen";
