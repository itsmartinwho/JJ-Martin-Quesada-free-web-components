import type { Metadata } from "next";
import { Aboreto, EB_Garamond } from "next/font/google";
import "./globals.css";

const aboreto = Aboreto({ subsets: ["latin"], weight: "400", variable: "--font-aboreto" });
const garamond = EB_Garamond({ subsets: ["latin"], variable: "--font-eb-garamond" });

export const metadata: Metadata = {
  title: "Steal this",
  description: "Repos as relics burning under an eclipse.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${aboreto.variable} ${garamond.variable}`}>
      <body>
        <main>{children}</main>
      </body>
    </html>
  );
}
