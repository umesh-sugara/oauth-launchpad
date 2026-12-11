import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "OAuth Launchpad — what it takes to get your OAuth app approved",
  description:
    "Look up an app and get a shareable guide to registering its OAuth app and getting it approved, tailored to what your agent needs to do.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <nav className="top">
          <Link href="/" className="brand">OAuth Launchpad</Link>
          <span className="muted small">OAuth app setup &amp; approval guides for agent builders</span>
        </nav>
        <main>{children}</main>
        <footer className="muted small">
          Guides describe provider policies as read on the date shown. Providers change them: check the cited source
          before relying on a number.
        </footer>
      </body>
    </html>
  );
}
