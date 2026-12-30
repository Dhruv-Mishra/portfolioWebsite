import type { CSSProperties } from "react";
import Link from "@/components/RouteLink";
import { FileText } from "lucide-react";
import FeaturedProjects from "@/components/home/FeaturedProjects";
import HeroTitle from "@/components/home/HeroTitle";
import HomeAboutPolaroid from "@/components/home/HomeAboutPolaroid";
import { NoteFace } from "@/components/home/NoteFace";
import SectionHead from "@/components/home/SectionHead";
import HomeChatIsland from "@/components/HomeChatIsland";
import HomeTerminalIsland from "@/components/HomeTerminalIsland";
import HomeVoiceNote from "@/components/voice/HomeVoiceNote";
import { PERSONAL_LINKS } from "@/lib/links";
import "@/components/home/home.css";

const INLINE_LINK_CLASS = "rounded-sm text-indigo-700 underline decoration-wavy decoration-indigo-300 underline-offset-4 transition-colors duration-[var(--dur-micro)] hover:text-indigo-900 hover:decoration-indigo-500 focus-ring dark:text-indigo-300 dark:decoration-indigo-500/60 dark:hover:text-indigo-200";
const WIDGET_TILT_STYLE = { '--hover-tilt-lift': '-2px', '--hover-tilt-scale': '1.005' } as CSSProperties;

export default function Home() {
  return (
    <div className="mx-auto grid w-full max-w-[70rem] grid-cols-1 gap-y-16 px-2 pb-4 pt-4 sm:px-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-x-16 lg:gap-y-20 lg:px-0 lg:pt-8">
      <section aria-label="Introduction" className="order-1 flex flex-col items-center gap-7 text-center lg:order-none lg:self-center lg:items-start lg:text-left">
        <HeroTitle />

        <div className="max-w-[var(--measure-lead)] font-body text-[length:var(--t-lead)] leading-[var(--lh-lead)] text-[var(--c-ink)] md:text-[length:var(--t-lead-md)]">
          <p className="mb-2 font-hand text-[length:var(--t-h3)] leading-[var(--lh-snug)] text-[var(--c-heading)] md:text-[length:var(--t-h3-md)]">Good question! Welcome to my sketchbook.</p>
          <p>I&apos;m Dhruv Mishra, a software engineer at Microsoft who loves building things. For the long answer, keep flipping.</p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-4 max-[359px]:gap-x-3 lg:justify-start">
          <HomeVoiceNote context={{ source: 'home', topic: 'home' }} />
          <a
            href={PERSONAL_LINKS.resume}
            target="_blank"
            rel="noopener noreferrer"
            data-hover-tilt
            data-disco-motion="wiggle"
            className="group relative inline-block focus-ring"
          >
            <NoteFace icon={FileText} label="Resume" tone="card" className="rotate-1" />
            <span className="sr-only"> (PDF, opens in a new tab)</span>
          </a>
        </div>
      </section>

      <div className="order-4 lg:order-none lg:self-center">
        <div
          data-disco-home-terminal
          data-hover-tilt
          data-disco-motion="breath"
          style={WIDGET_TILT_STYLE}
          className="relative z-20 transition-transform duration-300 md:rotate-1 md:hover:rotate-0"
        >
          <HomeTerminalIsland />
        </div>
      </div>

      <FeaturedProjects className="order-2 lg:order-none lg:col-span-2" />

      <section aria-labelledby="about-mini-heading" className="order-5 lg:order-none lg:pt-3">
        <SectionHead id="about-mini-heading" title="About me" href="/about" link="More about me" />
        {/* On phones the text runs round the photo, as it would on a page. */}
        <div className="flow-root sm:flex sm:gap-7">
          <HomeAboutPolaroid className="float-left mb-2 mr-5 mt-1 sm:float-none sm:m-0" />
          <div className="max-w-[36ch] space-y-4 font-body text-[length:var(--t-body-md)] leading-[var(--lh-body)] text-[var(--c-ink)]">
            <p>IIIT Delhi grad and Codeforces Expert. Off the clock I lift, play chess, and run PCs faster than their makers intended.</p>
            <p>
              Say hello by <a href={PERSONAL_LINKS.email} className={INLINE_LINK_CLASS}>email</a> or on <a href={PERSONAL_LINKS.linkedin} target="_blank" rel="noopener noreferrer" className={INLINE_LINK_CLASS}>LinkedIn<span className="sr-only"> (opens in a new tab)</span></a>, or <Link href="/guestbook" prefetch={false} className={INLINE_LINK_CLASS}>sign my guestbook</Link>.
            </p>
          </div>
        </div>
      </section>

      <section aria-labelledby="home-chat-heading" className="order-3 lg:order-none">
        <div
          data-disco-home-chat
          data-disco-motion="breath"
          className="relative z-20 transition-transform duration-300 md:-rotate-[0.6deg] md:hover:rotate-0 md:focus-within:rotate-0"
        >
          <HomeChatIsland />
        </div>
      </section>
    </div>
  );
}
