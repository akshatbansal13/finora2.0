import Link from "next/link";
import HomeIntro, { ReplayIntro } from "@/components/intro/HomeIntro";
import HeroReport from "@/components/landing/HeroReport";
import ZoomOut from "@/components/landing/ZoomOut";
import Method from "@/components/landing/Method";
import Poster from "@/components/landing/Poster";
import Prices from "@/components/landing/Prices";
import { PaperMoney, Rebalance } from "@/components/landing/Practice";
import Flood from "@/components/landing/Flood";
import { Reveal } from "@/components/app/ui";
import Logo from "@/components/Logo";

const LINK = "rounded underline-offset-4 hover:underline focus-visible:outline-white";

const QUESTIONS = [
  ["Does Finora trade real money?", "No. Portfolios hold paper money only. Finora is not connected to a broker."],
  ["Which stocks can I look up?", "US and Indian stocks. Use the Yahoo Finance ticker, such as AAPL for Apple or RELIANCE.NS for Reliance."],
  ["What can I upload?", "PDF files up to 50 MB, such as annual reports, 10-K and 10-Q filings, and earnings call transcripts."],
  ["Is this financial advice?", "No. Reports are written by AI for research and learning. Check the sources before you decide anything."],
];

export default function LandingPage() {
  return (
    <div className="landing bg-background text-foreground">
      <HomeIntro />

      {/* Light: picks up the intro's black and climbs through orange to cream. Dark: stays on ink, with a poster in place of the centred words. */}
      <div id="hero" className="overflow-clip bg-[linear-gradient(180deg,#050505_0,#120b08_16%,#2b1b14_34%,#a33a12_50%,#ff5a1f_64%,#f7a67f_80%,var(--surface)_97%)] dark:bg-[linear-gradient(transparent_80%,var(--surface))]">
        <header className="mx-auto flex max-w-[76rem] items-center justify-between px-4 py-5 text-[#ece6dc] sm:px-8 dark:max-w-none">
          <Logo />
          <nav aria-label="Main" className="flex items-center gap-6 text-lg font-medium md:gap-9 md:text-xl">
            <a href="#method" className={`hidden md:inline ${LINK}`}>How it works</a>
            <a href="#practice" className={`hidden md:inline ${LINK}`}>Paper trading</a>
            <Link href="/settings" className={LINK}>Settings</Link>
            <Link href="/dashboard" className={LINK}>Open the app</Link>
          </nav>
        </header>
        <Poster />
        <div className="mx-auto max-w-[76rem] px-4 pb-24 sm:px-8 dark:pt-16">
          <div className="mx-auto flex max-w-4xl flex-col items-center pb-16 pt-16 text-center text-[#ece6dc] sm:pb-20 sm:pt-24 dark:hidden">
            <h1 className="text-[clamp(2.75rem,7.4vw,6rem)] font-semibold leading-[0.98] tracking-[-0.045em]">Stock research that shows its sources</h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-[#d8c6ae] sm:text-xl">Finora studies a company, argues for and against its stock, and numbers the source of each claim.</p>
            <Link href="/reports" className="mt-8 inline-flex min-h-13 items-center rounded-lg bg-[#ece6dc] px-7 text-lg font-semibold text-[#050505] transition-colors hover:bg-[#d8c6ae] focus-visible:outline-white">Research a stock</Link>
          </div>
          <HeroReport />
        </div>
      </div>

      <ZoomOut />
      <Method />
      <Prices />
      <PaperMoney />
      <Rebalance />

      <section className="mx-auto max-w-[76rem] px-4 py-24 sm:px-8 sm:py-36">
        <Reveal><h2 className="text-4xl font-semibold leading-[1.05] sm:text-6xl">Before you start</h2></Reveal>
        <dl className="mt-12 grid gap-x-16 gap-y-10 sm:grid-cols-2">
          {QUESTIONS.map(([question, answer], i) => (
            <Reveal key={question} delay={(i % 2) * 0.08}>
              <dt className="text-xl font-semibold">{question}</dt>
              <dd className="mt-2 max-w-md text-lg leading-relaxed text-muted">{answer}</dd>
            </Reveal>
          ))}
        </dl>
      </section>

      <Flood />

      <footer className="border-line bg-[#050505] text-[#ece6dc] dark:border-t">
        <div className="mx-auto flex max-w-[76rem] flex-col gap-10 px-4 py-14 sm:px-8 md:flex-row md:items-end md:justify-between">
          <div>
            <Logo />
            <p className="mt-4 max-w-sm text-on-deep-muted">Reports are written by AI for research and learning. They are not financial advice.</p>
          </div>
          <div className="flex flex-wrap gap-x-8 gap-y-3">
            <Link href="/dashboard" className={LINK}>Open the app</Link>
            <ReplayIntro className={LINK} />
            <a href="https://github.com/akshatbansal13" target="_blank" rel="noopener noreferrer" className={LINK}>GitHub</a>
            <a href="https://www.linkedin.com/in/akshat13bansal/" target="_blank" rel="noopener noreferrer" className={LINK}>LinkedIn</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
