/**
 * The same video shared twice must come out as one link (lib/source-url.ts).
 * The first block is the real links in production as of Nov 2026, each paired
 * with a re-share carrying a different tracking tag.
 */
import { canonicalSourceUrl, sourceKey } from "../lib/source-url";

let fail = 0;
const check = (label: string, got: string | null, want: string | null) => {
  const ok = got === want;
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(44)} ${got}${ok ? "" : `   want: ${want}`}`);
};
const same = (label: string, a: string, b: string) =>
  check(label, String(canonicalSourceUrl(a) === canonicalSourceUrl(b) && sourceKey(a) === sourceKey(b)), "true");
const differ = (label: string, a: string, b: string) =>
  check(label, String(sourceKey(a) === sourceKey(b)), "false");

console.log("=== production links, re-shared ===");
same("instagram stkn vs igsh", "https://www.instagram.com/reel/DWT22AyCXxT/?stkn=ZmNlaH", "https://www.instagram.com/reel/DWT22AyCXxT/?igsh=MWx3b2lw");
same("instagram igsi vs bare", "https://www.instagram.com/reel/DV76WUDDgWH/?igsi=aHY4d3", "https://instagram.com/reel/DV76WUDDgWH");
same("instagram /reels/ and /p/", "https://www.instagram.com/reels/DV76WUDDgWH/", "https://www.instagram.com/p/DV76WUDDgWH/");
same("instagram with account in path", "https://www.instagram.com/itmasjid/reel/DV76WUDDgWH/", "https://www.instagram.com/reel/DV76WUDDgWH/");
same("youtu.be is= vs si=", "https://youtu.be/l7vfky7lack?is=GMhccMpowE9vLfX0", "https://youtu.be/l7vfky7lack?si=abc");
same("youtu.be vs watch", "https://youtu.be/l7vfky7lack", "https://www.youtube.com/watch?v=l7vfky7lack&t=42s");
same("shorts vs watch", "https://youtube.com/shorts/l7vfky7lack?feature=share", "https://m.youtube.com/watch?v=l7vfky7lack");
same("tiktok _t vs bare", "https://www.tiktok.com/@qari.x/video/7412345678901234567?_t=8p&_r=1", "https://tiktok.com/@qari.x/video/7412345678901234567");
same("tiktok short link query", "https://vm.tiktok.com/ZMh1aBcDe/?k=1", "https://vm.tiktok.com/ZMh1aBcDe");

console.log("\n=== different videos stay different ===");
differ("two reels", "https://www.instagram.com/reel/DWT22AyCXxT/", "https://www.instagram.com/reel/DV76WUDDgWH/");
differ("two youtube ids", "https://youtu.be/l7vfky7lack", "https://youtu.be/l7vfky7lacK");
differ("reel id that prefixes another", "https://www.instagram.com/reel/DWT22/", "https://www.instagram.com/reel/DWT22AyCXxT/");
differ("two tiktoks", "https://www.tiktok.com/@a/video/111", "https://www.tiktok.com/@a/video/112");

console.log("\n=== the form yt-dlp is handed ===");
check("youtu.be", canonicalSourceUrl("https://youtu.be/l7vfky7lack?is=x"), "https://www.youtube.com/watch?v=l7vfky7lack");
check("instagram", canonicalSourceUrl("https://instagram.com/p/DV76WUDDgWH/?img_index=1"), "https://www.instagram.com/reel/DV76WUDDgWH/");
check("tiktok", canonicalSourceUrl("https://m.tiktok.com/@qari.x/video/741?lang=en"), "https://www.tiktok.com/@qari.x/video/741");

// Dec 15 2026: shapes from the phones' share sheets that were misfiled.
check("an Instagram share id is no shortcode", sourceKey("https://www.instagram.com/share/reel/BAKO-f_Mje"), "https://www.instagram.com/share/reel/BAKO-f_Mje");
check("an Instagram sound's page is no reel", sourceKey("https://www.instagram.com/reels/audio/1234567/"), "https://www.instagram.com/reels/audio/1234567/");
check("a bare tiktok.com/t/ short link gets the www. yt-dlp reads", canonicalSourceUrl("https://tiktok.com/t/ZTabc123/?k=1"), "https://www.tiktok.com/t/ZTabc123/");
check("vt.tiktok.com is kept as it is", canonicalSourceUrl("https://vt.tiktok.com/ZSabc123x/?k=1"), "https://vt.tiktok.com/ZSabc123x/");

console.log(fail ? `\n${fail} failed` : "\nall passed");
process.exit(fail ? 1 : 0);
