/**
 * The sites an import can read, and their hosts. On its own, importing
 * nothing, so both yt-dlp's wrapper (lib/extract.ts) and the check on a link
 * a tester pastes (lib/link-read.ts) hold one list.
 */
export type SourceSite = "youtube" | "tiktok" | "instagram";

const HOSTS: Record<SourceSite, string[]> = {
  youtube: [
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
  ],
  // vt. is the short link TikTok's app hands out outside the US (yt-dlp
  // reads vm. and vt. alike).
  tiktok: ["tiktok.com", "www.tiktok.com", "vm.tiktok.com", "vt.tiktok.com", "m.tiktok.com"],
  instagram: [
    "instagram.com",
    "www.instagram.com",
    "m.instagram.com",
    "instagr.am",
  ],
};

const HOST_TO_SITE = new Map<string, SourceSite>(
  Object.entries(HOSTS).flatMap(([site, hosts]) =>
    hosts.map((h) => [h, site as SourceSite] as const),
  ),
);

export function siteForHost(hostname: string): SourceSite | null {
  return HOST_TO_SITE.get(hostname.toLowerCase()) ?? null;
}
