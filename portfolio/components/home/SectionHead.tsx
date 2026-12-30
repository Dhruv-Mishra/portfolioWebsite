import Link from '@/components/RouteLink';

/** A home section's title and the one place it leads to. */
export default function SectionHead({ id, title, href, link }: { id: string; title: string; href: string; link: string }) {
  return (
    <div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-4 lg:mb-6">
      <h2 id={id} className="font-hand ink-heavy text-[length:var(--t-h2)] leading-[var(--lh-snug)] text-[var(--c-heading)] md:text-[length:var(--t-h2-md)]">
        {title}
      </h2>
      <Link
        href={href}
        prefetch={false}
        className="inline-flex min-h-11 items-center font-hand text-lg text-[var(--c-ink-muted)] underline decoration-wavy decoration-[var(--c-ink-faint)] underline-offset-4 transition-colors hover:text-[var(--c-ink)] focus-ring"
      >
        {link}
      </Link>
    </div>
  );
}
