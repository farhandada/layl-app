import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import RegisterSW from "@/components/register-sw";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Recitations",
  description: "Personal Quran recitation library",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Recitations",
    statusBarStyle: "black-translucent",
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
    >
      <body className="min-h-full bg-bg text-text">
        {children}
        <RegisterSW />
      </body>
    </html>
  );
}
