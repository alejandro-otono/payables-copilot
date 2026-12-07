import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Payables Co-pilot",
  description: "AI-assisted supplier invoice processing for a multi-property hotel group. Independent concept, synthetic data.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen flex flex-col bg-stone-50 text-stone-900 antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:m-2 focus:rounded focus:bg-white focus:px-3 focus:py-2 focus:ring-2 focus:ring-blue-700">
          Skip to content
        </a>
        <header className="border-b border-stone-200 bg-white">
          <nav aria-label="Main" className="mx-auto flex max-w-7xl items-center gap-6 px-6 h-12 text-sm">
            <Link href="/" className="font-semibold tracking-tight">Payables Co-pilot</Link>
            <Link href="/" className="text-stone-700 hover:text-stone-950">Inbox</Link>
          </nav>
        </header>
        <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-6 py-6">{children}</main>
        <footer className="border-t border-stone-200 bg-white">
          <p className="mx-auto max-w-7xl px-6 py-3 text-xs text-stone-600">
            Independent concept by Sascha Herbst. Synthetic data. Not affiliated with any company.
          </p>
        </footer>
      </body>
    </html>
  );
}
