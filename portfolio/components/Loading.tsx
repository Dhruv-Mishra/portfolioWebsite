/** Decorative route-transition spinner; Next's route announcer reports the page change to assistive tech. */
export function RouteLoadingIndicator() {
  return (
    <div className="flex min-h-[400px] flex-col items-center justify-center gap-6 p-8" aria-hidden="true">
      <div className="h-16 w-16 animate-spin rounded-full border-4 border-[var(--c-ink-faint)] border-t-[var(--c-ink)] motion-reduce:animate-none" />
      <p className="font-hand text-xl text-[var(--c-ink-muted)] animate-pulse motion-reduce:animate-none">
        Loading...
      </p>
    </div>
  );
}
