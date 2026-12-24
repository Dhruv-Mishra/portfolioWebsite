"use client";

import type { ComponentProps } from 'react';
import Link, { useLinkStatus } from 'next/link';
import { usePathname } from 'next/navigation';
import { pageTurn } from '@/lib/pageTurn';

/** Marks the trip for app/motion.css: the current page starts turning away, that way, while the next one is prepared. */
function PendingMarker({ href }: { href: ComponentProps<typeof Link>['href'] }) {
  const { pending } = useLinkStatus();
  return pending ? <PendingTrip href={typeof href === 'string' ? href : href.pathname ?? '/'} /> : null;
}

function PendingTrip({ href }: { href: string }) {
  const to = href.split(/[?#]/, 1)[0];
  const from = usePathname();
  return <span data-route-pending={to && to !== from ? pageTurn(from, to) : ''} className="hidden" role="status">Loading page…</span>;
}

/** Keep the pending state inside Next's link, even when the link itself is in a closed drawer. */
export default function RouteLink({ children, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link {...props}>
      {children}
      <PendingMarker href={props.href} />
    </Link>
  );
}
