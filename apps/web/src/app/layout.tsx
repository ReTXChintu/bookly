import type { Metadata } from "next";
import { Fraunces, Geist_Mono, Literata, Manrope } from "next/font/google";
import "./globals.css";

// The redesign's faces: Fraunces for titles, Manrope for the interface, Literata for the book's own text.
const fraunces = Fraunces({ variable: "--font-fraunces", subsets: ["latin"], axes: ["opsz"] });
const manrope = Manrope({ variable: "--font-manrope", subsets: ["latin"] });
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
    <html lang="en" className={`${fraunces.variable} ${manrope.variable} ${literata.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
