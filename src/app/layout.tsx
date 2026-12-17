import type { Metadata } from "next";
import { Fredoka, Nunito_Sans, Source_Serif_4 } from "next/font/google";
import "./globals.css";

const display = Fredoka({ variable: "--font-display", subsets: ["latin"] });
const sans = Nunito_Sans({ variable: "--font-sans", subsets: ["latin"] });
const serif = Source_Serif_4({ variable: "--font-serif", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "ilovelegal — Tax law on a date",
  description: "Ask Savant about French and US tax law, compare versions and check the answer against the official text.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${serif.variable}`}>
      <body>{children}</body>
    </html>
  );
}
