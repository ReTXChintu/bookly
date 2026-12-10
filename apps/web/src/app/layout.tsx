import type { Metadata } from "next";
import { Figtree, Geist_Mono, Literata } from "next/font/google";
import "./globals.css";

// Figtree for the interface, Literata for anything that is read: titles and the book's text.
const figtree = Figtree({ variable: "--font-figtree", subsets: ["latin"] });
const literata = Literata({ variable: "--font-literata", subsets: ["latin"], style: ["normal", "italic"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Bookly",
  description: "Find books, see what readers think, and keep your shelves.",
};

// Every page reads this user's own data, so nothing is built ahead of time.
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${figtree.variable} ${literata.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
