/** Subtle top hairline progress indicator shown during slower route transitions. */
export function RouteLoadingIndicator() {
  return (
    <div className="route-loading-bar" aria-hidden="true">
      <span className="route-loading-bar__stroke" />
    </div>
  );
}
