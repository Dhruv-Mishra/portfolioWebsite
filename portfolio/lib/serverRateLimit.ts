// lib/serverRateLimit.ts — Shared server-side in-memory rate limiter

interface RateLimitConfig {
  /** Maximum requests allowed within the window */
  maxRequests: number;
  /** Time window in milliseconds */
  windowMs: number;
  /** Maximum per-IP buckets before sharing an overflow bucket (default: 500) */
  maxTrackedIPs?: number;
  /** Cleanup frequency in request count (default: 50) */
  cleanupInterval?: number;
}

interface RateLimitResult {
  limited: boolean;
  retryAfter: number;
}

/**
 * Creates a per-IP rate limiter with configurable limits.
 * Uses an in-memory sliding window — suitable for single-instance deployments.
 */
export function createServerRateLimiter(config: RateLimitConfig) {
  const { maxRequests, windowMs, maxTrackedIPs = 500, cleanupInterval = 50 } = config;
  const ipRequests = new Map<string, number[]>();
  let overflowRequests: number[] = [];
  let requestsSinceCleanup = 0;

  function evictStaleEntries(): void {
    const cutoff = Date.now() - windowMs;
    for (const [ip, times] of ipRequests) {
      const valid: number[] = [];
      for (const t of times) {
        if (t > cutoff) valid.push(t);
      }
      if (valid.length === 0) {
        ipRequests.delete(ip);
      } else if (valid.length < times.length) {
        ipRequests.set(ip, valid);
      }
    }
    if (overflowRequests.length > 0) {
      overflowRequests = overflowRequests.filter(t => t > cutoff);
    }
  }

  function check(ip: string): RateLimitResult {
    requestsSinceCleanup++;
    if (requestsSinceCleanup >= cleanupInterval || (!ipRequests.has(ip) && ipRequests.size >= maxTrackedIPs)) {
      requestsSinceCleanup = 0;
      evictStaleEntries();
    }

    const now = Date.now();
    const windowStart = now - windowMs;
    const overflow = !ipRequests.has(ip) && ipRequests.size >= maxTrackedIPs;
    const times = (overflow ? overflowRequests : ipRequests.get(ip) ?? []).filter(t => t > windowStart);

    if (times.length >= maxRequests) {
      const retryAfter = Math.max(0, Math.ceil((times[0] + windowMs - now) / 1000));
      return { limited: true, retryAfter };
    }

    times.push(now);
    if (overflow) overflowRequests = times;
    else ipRequests.set(ip, times);
    return { limited: false, retryAfter: 0 };
  }

  return { check };
}

/** Extract the client IP from the trusted reverse-proxy header only. */
export function getClientIP(request: { headers: { get(name: string): string | null } }): string {
  return request.headers.get('x-real-ip')?.trim() || 'unknown';
}
