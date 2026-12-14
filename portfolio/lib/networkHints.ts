/**
 * Save-Data / slow-connection gate for non-critical warmup (route prefetch, superuser chunks, sounds).
 * Dependency-free so lazily loaded modules can share it without importing each other.
 * Without the Network Information API (Safari, Firefox) warmup stays allowed.
 */
interface NetworkInformation {
  readonly saveData?: boolean;
  readonly effectiveType?: string;
  readonly downlink?: number;
}

const SLOW_EFFECTIVE_TYPES = new Set(['slow-2g', '2g', '3g']);

function getConnection(): NetworkInformation | undefined {
  if (typeof navigator === 'undefined') return undefined;
  return (navigator as Navigator & { connection?: NetworkInformation }).connection;
}

export function canWarmNoncriticalAssets(): boolean {
  const conn = getConnection();
  if (!conn) return true;
  if (conn.saveData === true) return false;
  return !SLOW_EFFECTIVE_TYPES.has(conn.effectiveType ?? '');
}

/** A connection can report "4g" even below 2 Mbps. Don't spend that bandwidth on unrequested pages. */
export function canWarmRoutes(): boolean {
  const downlink = getConnection()?.downlink;
  return canWarmNoncriticalAssets() && (downlink === undefined || downlink >= 2);
}

/** Autoplays preview videos only when network and lite-mode budgets permit. */
export function canAutoplayPreviewVideo(): boolean {
  if (!canWarmNoncriticalAssets()) return false;
  const dataset = typeof document !== 'undefined' ? document.documentElement?.dataset : undefined;
  if (dataset && 'lite' in dataset) return false;
  return true;
}
