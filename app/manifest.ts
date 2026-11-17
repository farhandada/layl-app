import type { MetadataRoute } from "next";

// Served at /manifest.webmanifest — kept public in middleware so iOS can read
// it before a session cookie exists.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Layl",
    short_name: "Layl",
    description: "Personal Quran recitation library",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#080d13",
    theme_color: "#080d13",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // The same file serves as the maskable one, which it may because the
      // mark is drawn inside the circle a mask crops to — see the geometry in
      // scripts/build-icons.ts. The crescent this replaces ran to the edges
      // and was declared maskable anyway, so a mask would have clipped it.
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
