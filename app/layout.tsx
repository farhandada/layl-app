import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import RegisterSW from "@/components/register-sw";
import PressFeedback from "@/components/press-feedback";
import "./globals.css";
import { SURAH_ORDER_KEY } from "@/lib/surah-order";
import { SPLASH_SIZES, splashName } from "@/lib/splash";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
/**
 * Amiri, for every line of Arabic: the surah names on Home, the ayat in
 * Discover and follow-along. Not through next/font like the two above. That
 * announces a font to preload in a `Link` response header and nowhere in the
 * page, and the Arabic was the last thing on Home to settle: names drawn in
 * the system's Arabic first and swapped a beat later, after the pictures
 * ("the pictures come up pretty quickly… the Arabic letters take pretty long",
 * the owner, with a screenshot of the names still in the fallback, Nov 2026).
 * A font asked for only once the stylesheet has arrived and a line of Arabic
 * has been laid out starts after everything the HTML names itself. So the
 * file has a fixed address (public/fonts, the service worker keeps it for
 * good) and the page asks for it in its own first bytes, below. The
 * @font-face is in globals.css.
 */
const AMIRI = "/fonts/amiri-arabic.woff2";

export const metadata: Metadata = {
  title: "Layl",
  description: "Personal Quran recitation library",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Layl",
    statusBarStyle: "black-translucent",
    // The launch screen: Home, empty, instead of the black iOS shows while a
    // home-screen app starts. One per screen shape, because iOS only uses an
    // exact match — see scripts/build-splash.ts.
    startupImage: [
      ...SPLASH_SIZES.map(([w, h, dpr]) => ({
        url: `/splash/${splashName(w, h, dpr)}`,
        media: `screen and (device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: portrait)`,
      })),
      // And one with no condition, for a phone none of the sizes matches.
      { url: `/splash/${splashName(402, 874, 3)}` },
    ],
  },
  other: {
    // Next 16 writes only the standard `mobile-web-app-capable` for
    // `appleWebApp.capable`, and iOS ties its launch images to the Apple
    // spelling: without it a home-screen launch opened on black, then white,
    // then the page, with none of public/splash shown (recorded in the iOS
    // Simulator, Nov 2026).
    "apple-mobile-web-app-capable": "yes",
  },
  icons: {
    icon: "/icons/icon-192.png",
    // iOS reads only this one when you Add to Home Screen.
    apple: "/icons/icon-180.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#080d13",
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
      style={{ background: "#080d13", colorScheme: "dark" }}
      // The first-paint script below adds data-surah-order before React
      // hydrates; that attribute is the script's, not a mismatch.
      suppressHydrationWarning
    >
      <head>
        {/* Before anything paints: Search's surahs the way round this phone
            keeps them (components/surah-order.tsx), so 114-first never
            draws 1 first and jumps. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if(localStorage.getItem(${JSON.stringify(SURAH_ORDER_KEY)})==="desc")document.documentElement.dataset.surahOrder="desc"}catch(e){}`,
          }}
        />
        <link rel="preload" href={AMIRI} as="font" type="font/woff2" crossOrigin="anonymous" />
      </head>
      <body className="min-h-full bg-bg text-text" style={{ background: "#080d13" }}>
        {children}
        {/* Outside the app group deliberately: the sign-in button deserves the
            same answer to a tap as everything behind it. */}
        <PressFeedback />
        <RegisterSW />
      </body>
    </html>
  );
}
