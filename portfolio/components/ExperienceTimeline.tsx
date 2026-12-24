"use client";

import Image from 'next/image';
import { useEffect, useRef, type CSSProperties } from 'react';
import { Trophy } from 'lucide-react';
import { AskAiButton } from '@/components/ui/AskAiButton';
import { FlyoutClose, FlyoutDialog, useFlyout } from '@/components/ui/Flyout';
import { MarkedText } from '@/components/ui/MarkedText';
import { TornPaper } from '@/components/ui/TornPaper';
import { experienceTimelineEntries, type ExperienceTimelineEntry } from '@/lib/experienceTimeline';
import './about/timeline.css';

/** Hung by hand, so no two hang quite straight. */
const TILTS = [-2.5, 2, -1.25, 3, -2, 1.5];

function Logo({ entry, className }: { entry: ExperienceTimelineEntry; className: string }) {
  return (
    <span className={className} aria-hidden="true">
      {entry.logo ? <Image src={entry.logo} alt="" width={40} height={40} unoptimized /> : <Trophy strokeWidth={1.75} />}
    </span>
  );
}

/** What is written on the back: a postcard with the employer's stamp, postmarked with the year it began. */
function Back({ entry, titleId }: { entry: ExperienceTimelineEntry; titleId: string }) {
  const { title, organization, location } = entry;
  return (
    <>
      <header className="pol-back-head">
        <div className="min-w-0">
          <h2 id={titleId} className="pol-back-title font-hand ink-heavy">{title}</h2>
          <p className="pol-back-when font-hand">{entry.dateLabel}</p>
          <p className="pol-back-where font-body">{title.includes(organization) ? location : `${organization}, ${location}`}</p>
        </div>
        <div className="pol-postage" aria-hidden="true">
          <Logo entry={entry} className="pol-postage-stamp" />
          <svg className="pol-postmark" viewBox="0 0 120 64" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
            <circle cx="32" cy="32" r="29" />
            <circle cx="32" cy="32" r="21" strokeWidth="1.5" />
            <path d="M66 17q7-6 13 0t13 0 13 0 11 0M68 27q7-6 13 0t13 0 13 0 9 0M68 37q7-6 13 0t13 0 13 0 9 0M66 47q7-6 13 0t13 0 13 0 11 0" />
            <text x="32" y="38" textAnchor="middle" fill="currentColor" stroke="none" className="font-hand" fontSize="17">{entry.dateLabel.match(/\d{4}/)?.[0]}</text>
          </svg>
        </div>
      </header>
      {entry.stories.map((story) => (
        <section key={story.title} className="pol-story">
          <h3 className="pol-story-title font-hand ink-heavy">{story.title}</h3>
          <p className="font-body"><MarkedText text={story.text} /></p>
        </section>
      ))}
      <p className="pol-back-tools font-body"><span className="mark-strong">Tools:</span> {entry.tools.join(', ')}</p>
    </>
  );
}

/**
 * The experience timeline as instant photos clipped to a wire mesh, newest first. Each photo develops as it is hung,
 * with one line written underneath. Opening one unclips it and turns it over: the story is written on the back.
 */
export default function ExperienceTimeline() {
  const { openId, open, close, onClose, slotRef, mode, dialogRef, sheetRef, contentRef } = useFlyout({ turnsOver: true });
  const lineRef = useRef<HTMLOListElement>(null);
  const shown = experienceTimelineEntries.find((entry) => entry.id === openId) ?? null;

  // Photos below the fold wait to be hung until the line scrolls in; without script they simply show.
  useEffect(() => {
    const line = lineRef.current;
    if (!line || typeof IntersectionObserver === 'undefined' || line.getBoundingClientRect().top < window.innerHeight) return;
    line.dataset.hang = 'wait';
    const hangObserver = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      line.dataset.hang = 'go';
      hangObserver.disconnect();
    }, { threshold: 0.2 });
    hangObserver.observe(line);
    return () => hangObserver.disconnect();
  }, []);

  return (
    <section id="experience" className="tl-section" aria-labelledby="experience-title">
      <h2 id="experience-title" className="tl-heading font-hand ink-heavy">Experience</h2>
      <ol ref={lineRef} className="pol-line">
        {experienceTimelineEntries.map((entry, index) => {
          const id = `tl-${entry.id}`;
          return (
            <li
              key={entry.id}
              ref={slotRef(entry.id)}
              className="pol"
              style={{ '--tilt': `${TILTS[index % TILTS.length]}deg`, '--i': index } as CSSProperties}
            >
              <article className="pol-photo" data-flyout-note data-category={entry.category} aria-labelledby={`${id}-title`}>
                <div className="pol-frame">
                  <div className="pol-picture">
                    <div className="pol-scene">
                      <Logo entry={entry} className="pol-logo" />
                      <h3 id={`${id}-title`} className="pol-title font-hand">
                        <button type="button" className="pol-open focus-ring" data-flyout-open aria-haspopup="dialog" aria-describedby={`${id}-when ${id}-impact`} onClick={() => void open(entry.id)}>
                          {entry.title}
                        </button>
                      </h3>
                    </div>
                    <span className="pol-develop" aria-hidden="true" />
                  </div>
                  <div className="pol-caption">
                    <p id={`${id}-when`} className="pol-date font-hand">{entry.dateLabel}</p>
                    <p id={`${id}-impact`} className="pol-impact font-body"><MarkedText text={entry.impact} /></p>
                  </div>
                </div>
              </article>
              <span aria-hidden="true" className="pol-peg" data-fastener="clip" />
            </li>
          );
        })}
      </ol>

      <FlyoutDialog dialogRef={dialogRef} mode={mode} onDismiss={close} onClose={onClose} labelledBy={shown ? `tl-${shown.id}-sheet` : undefined}>
        {shown ? (
          <article ref={sheetRef} className="flyout-sheet torn-sheet pol-back" data-category={shown.category}>
            <TornPaper />
            {/* Outside the scrolling part, so the way out is always in reach. */}
            <FlyoutClose onClose={close} label="Close photo" />
            <div ref={contentRef} className="pol-back-scroll">
              <Back entry={shown} titleId={`tl-${shown.id}-sheet`} />
              <AskAiButton
                topic="about"
                source="resume"
                focus={{ kind: 'experience', id: shown.id }}
                chatPrompt={`Tell me more about your experience as ${shown.title} at ${shown.organization}.`}
                label="Ask AI Dhruv about this"
                compact
              />
            </div>
          </article>
        ) : null}
      </FlyoutDialog>
    </section>
  );
}
