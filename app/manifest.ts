import type { MetadataRoute } from "next";

// Served at /manifest.webmanifest — kept public in middleware so iOS can read
// it before a session cookie exists.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Recitations",
    short_name: "Recitations",
    description: "Personal Quran recitation library",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#09090b",
    theme_color: "#09090b",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
