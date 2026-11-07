import type { Metadata } from "next";
import { withBase } from "./lib/base-path";
import "./globals.css";
import "./chow-additions.css";
import "./chow-controls.css";

// Simmer, the stockpot. The version query makes browsers fetch him instead of reusing an older cached icon.
const FAVICON = withBase("/favicon.svg") + "?v=simmer";

export const metadata: Metadata = {
  title: "chow · Dinner together",
  description: "A little dinner group. Cook, share, and eat together.",
  icons: {
    icon: FAVICON,
    shortcut: FAVICON,
  },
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
