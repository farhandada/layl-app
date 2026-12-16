/**
 * Testers told, once, that a reciter they asked for in Feedback is on Layl
 * (components/request-news.tsx). The owner's ask, Dec 15 2026, after Islam
 * Sobhi was added at Mahmoud E.'s request: "when mahmoud opens the app again
 * hook him up with a message", their pick 1 (mockups/request-fulfilled).
 *
 * Kept by hand, not read from Feedback: a request is a typed name, and a
 * wrong match would tell someone their reciter is here when he isn't. Seen
 * is kept on the phone, so nothing records when it was opened. Take an entry
 * out once it has been shown.
 */
export const REQUEST_NEWS: readonly { accountId: string; reciterId: string }[] = [
  // Mahmoud E., who asked for Islam Sobhi on Dec 10 2026.
  { accountId: "cmx2m07ri000021pjhak5gaou", reciterId: "cmxovflox0000uuu3ly4yw0w2" },
  // Aayan G., who sent a Badr Al Turki link from Add on Dec 13 2026; his
  // whole mushaf was added Dec 15 (the owner: "show the same noti").
  { accountId: "cmxhphlrq000921o72io3gvuw", reciterId: "cmxl7ol7d0000t1u35mbnpx2r" },
];

/** The phone's note that this reciter's message was shown. */
export const requestNewsSeenKey = (reciterId: string) => `layl:request-news-seen:${reciterId}`;
