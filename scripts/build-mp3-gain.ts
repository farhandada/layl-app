/**
 * Makes public/mp3-gain.js, the service worker's copy of lib/mp3-gain.ts.
 *
 *   npx tsx scripts/build-mp3-gain.ts
 *
 * The worker is a plain script (public/sw.js) and loads this with
 * importScripts; the page imports the TypeScript. One source, so the two
 * can't drift — `pnpm test:mp3-gain` fails when the copy is stale.
 */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const SOURCE = path.join(process.cwd(), "lib/mp3-gain.ts");
const OUT = path.join(process.cwd(), "public/mp3-gain.js");

export function buildWorkerCopy(): string {
  const js = ts.transpileModule(fs.readFileSync(SOURCE, "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2019, module: ts.ModuleKind.CommonJS, removeComments: false },
  }).outputText;
  return (
    "/* Generated from lib/mp3-gain.ts by scripts/build-mp3-gain.ts — do not edit. */\n" +
    "(function () {\n  var exports = {};\n" +
    js.replace(/^"use strict";\n/, "") +
    "\n  self.Mp3Gain = exports;\n})();\n"
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  fs.writeFileSync(OUT, buildWorkerCopy());
  console.log(`wrote ${path.relative(process.cwd(), OUT)}`);
}
