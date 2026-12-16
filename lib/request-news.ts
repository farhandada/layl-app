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

/** The reciter a "… is here" sheet shows: who, and how many surahs of theirs. */
export type RequestNewsReciter = { id: string; name: string; honorific: string; photoUrl: string | null; count: number };

/** The phone's note that the "added" sheet was shown for this recitation. */
export const addedNewsSeenKey = (trackId: string) => `layl:added-seen:${trackId}`;

/**
 * How long after it goes up a recitation someone sent still greets them on
 * Home: a week, so an old one never surfaces the first time this ships.
 */
export const ADDED_NEWS_DAYS = 7;

/** A request from Add that a published recitation answers. */
export type AnsweredRequest = {
  askedAt: Date;
  trackId: string;
  reciterId: string;
  publishedAt: Date;
  /** They have played it already: it needs no telling. */
  heard: boolean;
};

export type AddedNewsPick =
  | { kind: "reciter"; reciterId: string; trackIds: string[] }
  | { kind: "added"; trackIds: string[] };

/**
 * What Home tells someone about what they sent (the owner, Dec 16 2026:
 * "every time someone's request gets fulfilled, next time they open the app
 * they get that popup", "or something like your contribution was added and
 * redirect them to it"). Automatic only for requests sent from Add, which
 * name a recording; a reciter asked for in Feedback is a typed name, so that
 * stays on REQUEST_NEWS by hand.
 *
 * A request that brought a reciter onto Layl (none of theirs was published
 * before it was sent) gets "… is here", the owner's sheet; any other gets
 * "added". Unheard and from the last ADDED_NEWS_DAYS only. Pure: the reads
 * are in addedNews (lib/link-requests.ts).
 */
export function pickAddedNews(
  answered: AnsweredRequest[],
  firstPublished: ReadonlyMap<string, Date>,
  now: Date,
): AddedNewsPick | null {
  const since = now.getTime() - ADDED_NEWS_DAYS * 86_400_000;
  const fresh = answered
    .filter((a) => !a.heard && a.publishedAt.getTime() >= since)
    .sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime());
  if (!fresh.length) return null;
  const trackIds = [...new Set(fresh.map((a) => a.trackId))];
  const brought = fresh.find((a) => {
    const first = firstPublished.get(a.reciterId);
    return first !== undefined && first.getTime() >= a.askedAt.getTime();
  });
  return brought ? { kind: "reciter", reciterId: brought.reciterId, trackIds } : { kind: "added", trackIds };
}
