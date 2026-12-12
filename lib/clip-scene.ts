/**
 * Which night scene sits behind a passage on Discover (pure, client-safe).
 *
 * The owner, Dec 4 2026, on the feed: it "pretty much looks the same every
 * single time. So a user wouldn't want to continue scrolling"; of drawn
 * night scenes: "that does look fantastic… that looks fire"; and they must
 * "alternate" and "match the vibe of what the ayah is kind of giving".
 *
 * So, in order:
 *  1. what the passage itself names — the moon, the sea, mountains, the
 *     night, the stars, the dawn — read from its meaning, whole words only;
 *  2. else its theme's scenes (lib/quran-themes.ts), a mood, not a picture
 *     of the thing: nothing here draws Paradise, the Fire, the Day, a
 *     person, an animal or an angel. Every scene is sky, land and water;
 *  3. else any scene.
 * Within a set the passage's own id picks, so a passage keeps its scene,
 * and the feed never shows one scene twice in a row (`noSceneTwice`).
 *
 * The pictures are drawn once by scripts/build-discover-scenes.ts into
 * public/discover-scenes; two of each, so a scene met again is not the
 * same picture.
 */

import { SCENE_PLACEHOLDERS, SCENES_DRAWN } from "@/lib/scene-placeholders";

export const SCENES = ["water", "ridges", "dunes", "twilight", "dawn", "deep", "star", "crescent", "still"] as const;
export type Scene = (typeof SCENES)[number];
/** How many pictures of each scene were drawn. */
export const SCENE_VARIANTS = 2;

/** A theme's mood. Kept sober for judgment and warning: dark sky, no drama. */
const FOR_THEME: Record<string, readonly Scene[]> = {
  mercy: ["still", "dawn", "water"],
  creation: ["star", "ridges", "water", "deep"],
  stories: ["dunes", "ridges", "crescent"],
  judgment: ["deep", "twilight"],
  reward: ["dawn", "still"],
  warning: ["twilight", "deep"],
  guidance: ["star", "crescent"],
  praise: ["deep", "star", "water"],
  revelation: ["crescent", "deep", "star"],
  patience: ["dawn", "still"],
};

/**
 * What a meaning names, as whole words of the translation the app shows
 * (Sahih International). English on purpose: in Arabic "night" (ليل) sits
 * inside "little" (قليل), and a prefix can hide a word.
 */
const NAMED: readonly [RegExp, readonly Scene[]][] = [
  [/\b(moon)\b/i, ["water", "crescent"]],
  [/\b(sea|seas|ocean|ships?)\b/i, ["water", "still"]],
  [/\b(mountains?)\b/i, ["ridges"]],
  [/\b(dawn|daybreak)\b/i, ["dawn"]],
  [/\b(stars?|constellations|lamps)\b/i, ["star", "deep"]],
  [/\b(twilight)\b/i, ["twilight"]],
  [/\b(night|nights)\b/i, ["deep", "crescent", "star"]],
  [/\b(desert|dunes)\b/i, ["dunes"]],
];

/**
 * The scenes with a moon or a bright star in the sky. Drawn in the top
 * right corner, beside the tabs; a passage with a long ayah fills the slide
 * from the tabs down and its words would run across it, so these are kept
 * for passages of short ayat (`longestAyahLetters` up to SKY_LIGHT_LETTERS,
 * the size `oneSize` draws largest: a line or two, mid-slide).
 */
export const SKY_LIGHT: readonly Scene[] = ["water", "crescent", "star"];
export const SKY_LIGHT_LETTERS = 70;

/** The scenes with light and ease in them. */
const BRIGHT: readonly Scene[] = ["dawn", "still"];

/** A stable number from a passage's id. */
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** The scenes a passage could sit on, best match first: named, then theme, then all. */
export function scenesFor(passage: {
  theme: string | null;
  meanings: (string | null)[];
  longestAyahLetters?: number;
}): readonly Scene[] {
  const crowded = (passage.longestAyahLetters ?? 0) > SKY_LIGHT_LETTERS;
  const fits = (scenes: readonly Scene[] | null | undefined) =>
    scenes && crowded ? scenes.filter((s) => !SKY_LIGHT.includes(s)) : scenes;
  // The thing named most across the passage's ayat wins; an ayah naming it once is enough.
  let best: readonly Scene[] | null = null;
  let most = 0;
  for (const [word, scenes] of NAMED) {
    const n = passage.meanings.filter((m) => m && word.test(m)).length;
    if (n > most) [best, most] = [scenes, n];
  }
  // A passage of warning or of the Day keeps a dark sky even where it names
  // the dawn or calm water ("their appointment is the morning", 11:81).
  const sober = passage.theme === "judgment" || passage.theme === "warning";
  const named = fits(best && sober ? best.filter((s) => !BRIGHT.includes(s)) : best);
  if (named?.length) return named;
  const mood = fits(passage.theme ? FOR_THEME[passage.theme] : null);
  if (mood?.length) return mood;
  return fits(SCENES)!;
}

export type SceneChoice = { scene: Scene; variant: number; among: readonly Scene[] };

/** One passage's scene and which picture of it; `among` lets the feed step aside from a repeat. */
export function sceneFor(passage: {
  id: string;
  theme: string | null;
  meanings: (string | null)[];
  longestAyahLetters?: number;
}): SceneChoice {
  const among = scenesFor(passage);
  const h = hash(passage.id);
  return { scene: among[h % among.length], variant: (h >>> 8) % SCENE_VARIANTS, among };
}

/**
 * The scene for the passage at `index`, given the one before it: its own,
 * unless that is what the last slide showed; then the next of its set, or
 * (a set of one) the same scene's other picture.
 */
export function noSceneTwice(choice: SceneChoice, before: { scene: Scene; variant: number } | null): { scene: Scene; variant: number } {
  if (!before || before.scene !== choice.scene) return { scene: choice.scene, variant: choice.variant };
  const other = choice.among.find((s) => s !== before.scene);
  if (other) return { scene: other, variant: choice.variant };
  return { scene: choice.scene, variant: (before.variant + 1) % SCENE_VARIANTS };
}

/**
 * The picture's address. `?v=` is what the pictures are as drawn
 * (`SCENES_DRAWN`, a hash written by pnpm scenes:placeholders): public/sw.js
 * keeps them across deploys, which kept per build left every first open
 * after a deploy without its scene (Dec 12 2026), and a redraw is a new
 * address, never a stale picture.
 */
export function sceneUrl(s: { scene: Scene; variant: number }): string {
  return `/discover-scenes/${s.scene}-${s.variant + 1}.webp?v=${SCENES_DRAWN}`;
}

/**
 * The same scene a few hundred bytes small, inline: drawn under the picture
 * so a slide is its own scene from its first frame, never the glow and then
 * the scene fading in over it (scripts/build-scene-placeholders.ts says why).
 */
export function scenePlaceholder(s: { scene: Scene; variant: number }): string | undefined {
  return SCENE_PLACEHOLDERS[`${s.scene}-${s.variant + 1}`];
}

/**
 * Every passage's scene, in the feed's order: each its own, stepped aside
 * from the slide before it (`noSceneTwice`). One function for the slides and
 * for the pictures fetched ahead of them (lib/clip-audio.ts `holdScenes`),
 * so what is fetched is what is drawn. A passage kept from before scenes has
 * none: the glow alone.
 */
export function feedScenes(clips: { scene?: SceneChoice | null }[]): ({ scene: Scene; variant: number } | null)[] {
  const scenes: ({ scene: Scene; variant: number } | null)[] = [];
  for (const c of clips) scenes.push(c.scene ? noSceneTwice(c.scene, scenes[scenes.length - 1] ?? null) : null);
  return scenes;
}
