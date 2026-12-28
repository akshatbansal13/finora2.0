import type { Metadata } from "next";
import { Bodoni_Moda, Inter, Outfit } from "next/font/google";
import ClientLayout from "@/components/ClientLayout";
import "./globals.css";

const outfit = Outfit({
  variable: "--font-outfit",
  subsets: ["latin"],
  display: "swap",
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const bodoni = Bodoni_Moda({
  variable: "--font-bodoni",
  subsets: ["latin"],
  weight: "500",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Finora — AI-Powered Investment Intelligence",
  description: "Multi-agent AI platform for investment research, portfolio optimization, and paper trading.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${outfit.variable} ${inter.variable} ${bodoni.variable} h-full antialiased dark`}
      suppressHydrationWarning
    >
      <body className="min-h-full bg-background text-foreground font-sans tracking-tight selection:bg-brand/30">
        {/* Runs before the first paint, so a saved light theme never flashes dark. */}
        <script dangerouslySetInnerHTML={{ __html: `try{if(localStorage.getItem("finora.theme")==="light")document.documentElement.classList.remove("dark")}catch{}` }} />
        <ClientLayout>{children}</ClientLayout>
      </body>
    </html>
  );
}
