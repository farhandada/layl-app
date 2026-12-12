/**
 * Which night scene sits behind a Discover passage (lib/clip-scene.ts,
 * lib/quran-themes.ts): what its ayat name, else its theme's mood, never one
 * scene twice in a row, and a picture on disk for every choice.
 *
 *   pnpm test:clip-scene
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { noSceneTwice, sceneFor, scenesFor, scenePlaceholder, sceneUrl, SCENES, SCENE_VARIANTS, SKY_LIGHT, type Scene } from "../lib/clip-scene";
import { THEMES, themeOf, themeOfPassage } from "../lib/quran-themes";
import { loadBySurah } from "../lib/quran-corpus";

let failed = 0;
function check(label: string, ok: boolean, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(64)} ${detail}`);
}
const same = (a: readonly Scene[], b: readonly Scene[]) => a.join() === b.join();

// What a passage names wins over its theme.
check("the moon named: moon on water or the crescent", same(scenesFor({ theme: "stories", meanings: ["And the moon - We have determined for it phases"] }), ["water", "crescent"]));
check("mountains named: ridges", same(scenesFor({ theme: null, meanings: ["And the mountains as stakes?"] }), ["ridges"]));
check("the dawn named: dawn", same(scenesFor({ theme: "creation", meanings: ["And by the dawn when it breathes"] }), ["dawn"]));
// Whole words only: "nightmare" is not the night, "season" not the sea.
check("part of a word names nothing", same(scenesFor({ theme: "guidance", meanings: ["a season of nightmares, unstarred"] }), ["star", "crescent"]));
// A passage of warning keeps a dark sky even where it names the dawn.
check("warning that names the dawn stays dark", same(scenesFor({ theme: "warning", meanings: ["Is not the dawn near?"] }), ["twilight", "deep"]));
check("judgment that names the sea keeps the water, not the calm", same(scenesFor({ theme: "judgment", meanings: ["And when the seas are filled with flame"] }), ["water"]));
// A long ayah fills the slide: no moon or star for its words to run across.
check("the moon named over a long ayah: no moon behind the words", !scenesFor({ theme: "creation", meanings: ["And the moon - We have determined for it phases"], longestAyahLetters: 180 }).some((s) => SKY_LIGHT.includes(s)));
check("guidance over a long ayah: any scene without a sky light", same(scenesFor({ theme: "guidance", meanings: [], longestAyahLetters: 200 }), SCENES.filter((s) => !SKY_LIGHT.includes(s))));
check("the moon named over short ayat keeps the moon", same(scenesFor({ theme: null, meanings: ["And the moon when it becomes full"], longestAyahLetters: 30 }), ["water", "crescent"]));
check("no name: the theme's mood", same(scenesFor({ theme: "patience", meanings: ["Indeed, with hardship [will be] ease."] }), ["dawn", "still"]));
check("no name, no theme: any scene", same(scenesFor({ theme: null, meanings: [null, "Say, He is Allah, [who is] One"] }), SCENES));
check("every theme has scenes of its own", THEMES.every((t) => scenesFor({ theme: t, meanings: [] }) !== SCENES));

// A passage keeps its scene; the feed never shows one scene twice running.
const a = sceneFor({ id: "t1:1-5", theme: "stories", meanings: [] });
check("a passage's scene is its own every time", JSON.stringify(a) === JSON.stringify(sceneFor({ id: "t1:1-5", theme: "stories", meanings: [] })));
const run: { scene: Scene; variant: number }[] = [];
let repeats = 0;
for (let i = 0; i < 400; i++) {
  const theme = i % 3 === 0 ? null : THEMES[i % THEMES.length];
  const meanings = i % 7 === 0 ? ["And the mountains as stakes?"] : [];
  const next = noSceneTwice(sceneFor({ id: `t${i}:1-9`, theme, meanings }), run[run.length - 1] ?? null);
  const before = run[run.length - 1];
  if (before && before.scene === next.scene && before.variant === next.variant) repeats++;
  run.push(next);
}
check("400 passages: no picture twice in a row", repeats === 0, `${repeats} repeats`);
const sameScene = run.filter((s, i) => i > 0 && s.scene === run[i - 1].scene).length;
// Mountains twice running have only ridges to sit on: the other picture of it.
check("the same scene twice only where a passage names just that", sameScene <= 400 / 7 / 7 + 4, `${sameScene} of 400`);
check("every scene turns up", SCENES.every((s) => run.some((r) => r.scene === s)));

// A picture for every scene and variant.
const missing = SCENES.flatMap((scene) =>
  Array.from({ length: SCENE_VARIANTS }, (_, variant) => sceneUrl({ scene, variant })).filter(
    (u) => !existsSync(path.join(process.cwd(), "public", u.split("?")[0])),
  ),
);
const small = SCENES.flatMap((scene) => Array.from({ length: SCENE_VARIANTS }, (_, variant) => ({ scene, variant }))).filter(
  (s) => !scenePlaceholder(s)?.startsWith("data:image/webp;base64,"),
);
check("every picture has its small copy inline", small.length === 0, small.map((s) => `${s.scene}-${s.variant + 1}`).join(" ") || "all");
check("every picture is on disk", missing.length === 0, missing.join(" ") || `${SCENES.length * SCENE_VARIANTS} pictures`);

// The theme file: known surahs and ayat, no ayah in two stretches, and no
// theme where none was read with confidence.
const corpus = loadBySurah();
let labelled = 0;
let total = 0;
for (const [surah, ayat] of corpus) {
  for (const x of ayat) {
    total++;
    if (themeOf(surah, x.ayah)) labelled++;
  }
}
check("most ayat have a theme, not all", labelled / total > 0.6 && labelled / total < 0.75, `${labelled} of ${total}`);
check("Yusuf is stories", themeOfPassage(12, 4, 20) === "stories", String(themeOfPassage(12, 4, 20)));
check("a passage past the end of a surah has none", themeOfPassage(112, 9, 12) === null);

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
