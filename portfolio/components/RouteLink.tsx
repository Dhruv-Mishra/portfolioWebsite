"use client";

import type { ComponentProps } from 'react';
import Link, { useLinkStatus } from 'next/link';

function PendingMarker() {
  const { pending } = useLinkStatus();
  return pending ? <span data-route-pending className="hidden" role="status">Loading page…</span> : null;
}

/** Keep the pending state inside Next's link, even when the link itself is in a closed drawer. */
export default function RouteLink({ children, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link {...props}>
      {children}
      <PendingMarker />
    </Link>
  );
}
