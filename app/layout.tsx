import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import RegisterSW from "@/components/register-sw";
import PressFeedback from "@/components/press-feedback";
import LaunchScreen from "@/components/launch-screen";
import "./globals.css";
import { SPLASH_SIZES, splashName } from "@/lib/splash";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Layl",
  description: "Personal Quran recitation library",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Layl",
    statusBarStyle: "black-translucent",
    // The launch screen: the mark on the app's background instead of the
    // black iOS shows while a home-screen app starts. One per screen shape,
    // because iOS only uses an exact match — see scripts/build-splash.ts.
    startupImage: [
      ...SPLASH_SIZES.map(([w, h, dpr]) => ({
        url: `/splash/${splashName(w, h, dpr)}`,
        media: `screen and (device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: portrait)`,
      })),
      // And one with no condition, for a phone none of the sizes matches.
      { url: `/splash/${splashName(402, 874, 3)}` },
    ],
  },
  icons: {
    icon: "/icons/icon-192.png",
    // iOS reads only this one when you Add to Home Screen.
    apple: "/icons/icon-180.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#09090b",
  // Required for env(safe-area-inset-*) to report real values on iPhone.
  viewportFit: "cover",
  width: "device-width",
  initialScale: 1,
  // Keeps a double-tap on the scrub bar from zooming the page.
  maximumScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      // The background inline, not only from the stylesheet. Until that file
      // arrives the page is drawn on white, and a home-screen app opening
      // cold showed about two seconds of it between the launch screen and
      // the app (recorded in the iOS Simulator). colorScheme makes the
      // browser's own canvas dark too.
      style={{ background: "#09090b", colorScheme: "dark" }}
    >
      <body className="min-h-full bg-bg text-text" style={{ background: "#09090b" }}>
        <LaunchScreen />
        {children}
        {/* Outside the app group deliberately: the sign-in button deserves the
            same answer to a tap as everything behind it. */}
        <PressFeedback />
        <RegisterSW />
      </body>
    </html>
  );
}
