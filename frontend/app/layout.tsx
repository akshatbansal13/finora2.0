import type { Metadata } from "next";
import { Figtree, Outfit } from "next/font/google";
import ClientLayout from "@/components/ClientLayout";
import "./globals.css";

const figtree = Figtree({ variable: "--font-figtree", subsets: ["latin"], display: "swap" });
/* Letters the coin in the intro. */
const outfit = Outfit({ variable: "--font-outfit", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "Finora: stock research with sources", template: "%s | Finora" },
  description: "Research a stock, read both sides with a source for each claim, and practise trades with paper money.",
  icons: { icon: "data:," }, // no tab icon, and no request for a missing one
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${figtree.variable} ${outfit.variable} h-full antialiased`} suppressHydrationWarning>
      <body className="min-h-full bg-background font-sans text-foreground">
        {/* Runs before the first paint, so a saved dark theme never flashes light and a seen intro never flashes at all. */}
        <script dangerouslySetInnerHTML={{ __html: `try{if(localStorage.getItem("finora.theme")==="dark")document.documentElement.classList.add("dark");if(localStorage.getItem("finora.intro"))document.documentElement.dataset.intro="seen"}catch{}` }} />
        <ClientLayout>{children}</ClientLayout>
      </body>
    </html>
  );
}
