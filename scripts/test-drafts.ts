/**
 * Proves a draft track cannot reach a browse surface.
 *
 * This is the one failure the draft state exists to prevent: a queued import
 * carries whatever detection guessed, and detection has named the wrong surah
 * at 0.9 confidence, so a draft leaking into home/search/favourites puts a
 * wrong label in front of everyone. The leak wouldn't announce itself either —
 * it looks exactly like a normal track, just wrong.
 *
 * Guarding it with a test rather than a code review because the risk isn't the
 * queries as they stand; it's the *next* one somebody adds. A new listing that
 * forgets publishedWhere() fails here instead of in the library.
 *
 * Creates a throwaway reciter and two tracks (one draft, one published)
 * against the local database, checks every exported listing, and deletes them
 * again — including on failure.
 *
 *   pnpm test:drafts
 */
// First, and before lib/prisma: it reads DATABASE_URL as it loads, and tsx
// doesn't populate .env the way `next` does.
import "dotenv/config";

import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  getContinueListening,
  getFavorites,
  getRecentTracks,
  getReciterCoverage,
  getReciterTracks,
  getSurahTracks,
  getTracksNeedingReview,
  searchTracks,
} from "@/lib/queries";

// Unmistakable in a listing, and unique enough that searchTracks can be aimed
// at it without matching anything real in the library.
const MARKER = `zzdrafttest-${randomUUID().slice(0, 8)}`;

async function main() {
  const reciter = await prisma.reciter.create({
    data: { name: `${MARKER} reciter` },
  });

  // Identical but for publishedAt, so anything that catches one and not the
  // other is the draft state working rather than an unrelated difference.
  const common = {
    reciterId: reciter.id,
    surahNumber: 1,
    surahName: "Al-Fatihah",
    durationSeconds: 60,
    // Both are made "resumable" and favourited below, so continue-listening
    // and favourites are actually exercised rather than trivially empty.
  };

  const draft = await prisma.track.create({
    data: {
      ...common,
      title: `${MARKER} draft`,
      audioUrl: `https://example.test/${MARKER}-draft.mp3`,
      sourceUrl: `https://example.test/${MARKER}-draft`,
      publishedAt: null,
    },
  });
  const live = await prisma.track.create({
    data: {
      ...common,
      title: `${MARKER} live`,
      audioUrl: `https://example.test/${MARKER}-live.mp3`,
      sourceUrl: `https://example.test/${MARKER}-live`,
      publishedAt: new Date(),
    },
  });

  // The owner's, since a script reads the library as its owner (lib/account.ts).
  await prisma.favorite.createMany({
    data: [{ trackId: draft.id }, { trackId: live.id }],
  });
  await prisma.trackState.createMany({
    data: [draft, live].map((t) => ({
      accountId: "owner",
      trackId: t.id,
      resumePositionSeconds: 30,
      lastPlayedAt: new Date(),
      playCount: 1,
    })),
  });

  let failures = 0;
  const check = (name: string, ids: string[]) => {
    const leaked = ids.includes(draft.id);
    // The published twin must show up, or the query returned nothing for an
    // unrelated reason and the draft's absence proves nothing.
    const sawLive = ids.includes(live.id);

    if (leaked) {
      console.error(`FAIL  ${name} — returned the draft`);
      failures += 1;
    } else if (!sawLive) {
      console.error(`FAIL  ${name} — returned neither; the check is vacuous`);
      failures += 1;
    } else {
      console.log(`ok    ${name}`);
    }
  };

  try {
    check("getRecentTracks", (await getRecentTracks(200)).map((t) => t.id));
    check("getFavorites", (await getFavorites()).map((t) => t.id));
    check("searchTracks", (await searchTracks(MARKER)).map((t) => t.id));
    check("getReciterTracks", (await getReciterTracks(reciter.id)).map((t) => t.id));
    // Both test tracks are filed as Al-Fatihah.
    check("getSurahTracks", (await getSurahTracks(1)).map((t) => t.id));
    check(
      "getContinueListening",
      (await getContinueListening(200)).map((t) => t.id),
    );
    // Coverage entries key on trackId, not id — the "vacuous" arm of check()
    // is what caught this reading undefined, which is the point of having it.
    check(
      "getReciterCoverage",
      (await getReciterCoverage(reciter.id)).entries.map((e) => e.trackId),
    );

    // The inverse: the review queue is the one place a draft *must* appear,
    // or it has been hidden everywhere and become unreachable.
    const review = (await getTracksNeedingReview(200)).map((t) => t.id);
    if (review.includes(draft.id)) {
      console.log("ok    getTracksNeedingReview — draft is reachable for review");
    } else {
      console.error("FAIL  getTracksNeedingReview — draft is hidden everywhere");
      failures += 1;
    }

    // A reciter the owner took off (Reciter.hiddenAt): unpublished on
    // purpose, so its drafts leave the review queue too — and every browse
    // surface still hides them.
    await prisma.reciter.update({ where: { id: reciter.id }, data: { hiddenAt: new Date() } });
    if ((await getTracksNeedingReview(200)).some((t) => t.id === draft.id)) {
      console.error("FAIL  getTracksNeedingReview — a hidden reciter's draft is waiting for review");
      failures += 1;
    } else {
      console.log("ok    getTracksNeedingReview — a hidden reciter's draft stays out");
    }
    check("getReciterTracks (hidden)", (await getReciterTracks(reciter.id)).map((t) => t.id));
  } finally {
    // Cascades take the tracks and favourites with the reciter.
    await prisma.reciter.delete({ where: { id: reciter.id } }).catch(() => {});
  }

  const leftover = await prisma.track.count({
    where: { title: { startsWith: MARKER } },
  });
  if (leftover > 0) {
    console.error(`FAIL  cleanup left ${leftover} test track(s) behind`);
    failures += 1;
  }

  await prisma.$disconnect();

  if (failures > 0) {
    console.error(`\n${failures} check(s) failed`);
    process.exit(1);
  }
  console.log("\nall draft checks passed");
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
