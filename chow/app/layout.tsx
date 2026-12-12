import type { Metadata, Viewport } from "next";
import { withBase } from "./lib/base-path";
import "./globals.css";
import "./chow-additions.css";
import "./chow-controls.css";
import "./front.css";
import "./week.css";

// Simmer, the stockpot. The version query makes browsers fetch him instead of reusing an older cached icon.
const FAVICON = withBase("/favicon.svg") + "?v=simmer";

export const metadata: Metadata = {
  title: "chow · Dinner together",
  description: "A little dinner group. Cook, share, and eat together.",
  manifest: withBase("/manifest.webmanifest"),
  icons: {
    icon: FAVICON,
    shortcut: FAVICON,
    apple: withBase("/icons/apple-touch-icon.png"),
  },
  appleWebApp: { capable: true, title: "chow", statusBarStyle: "default" },
};

// The app's background behind the status bar, in light and dark (see globals.css); applyMode in
// components/group-sheets.tsx follows the device's own light-or-dark choice. `cover` lets the phone frame reach the
// notch and home bar, which the layout pads for with safe-area insets.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#EEF2F5" },
    { media: "(prefers-color-scheme: dark)", color: "#171C26" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
