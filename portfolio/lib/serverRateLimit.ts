// lib/serverRateLimit.ts — Shared server-side in-memory rate limiter

import { isIPv6 } from 'node:net';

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

const MIN_SWEEP_INTERVAL_MS = 1_000;

export function normalizeClientIP(raw: string): string {
  const ip = raw.trim();
  if (!ip) return 'unknown';
  if (!isIPv6(ip)) return ip;

  let address = ip.toLowerCase().split('%')[0];
  const tail = address.slice(address.lastIndexOf(':') + 1);
  if (tail.includes('.')) {
    const octets = tail.split('.').map(Number);
    address = `${address.slice(0, address.lastIndexOf(':'))}:${((octets[0] << 8) | octets[1]).toString(16)}:${((octets[2] << 8) | octets[3]).toString(16)}`;
  }
  const [left, right] = address.split('::');
  const leading = left ? left.split(':') : [];
  const trailing = right ? right.split(':') : [];
  const groups = (right === undefined
    ? leading
    : [...leading, ...Array<string>(8 - leading.length - trailing.length).fill('0'), ...trailing])
    .map(group => group.padStart(4, '0'));

  if (groups.slice(0, 5).every(group => group === '0000') && groups[5] === 'ffff') {
    const high = Number.parseInt(groups[6], 16);
    const low = Number.parseInt(groups[7], 16);
    return `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`;
  }
  return `${groups.slice(0, 4).join(':')}::/64`;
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
  let lastSweepAt = -Infinity;

  function pruneExpired(now: number): void {
    if (now - lastSweepAt < MIN_SWEEP_INTERVAL_MS) return;
    lastSweepAt = now;
    requestsSinceCleanup = 0;
    const cutoff = now - windowMs;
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
    ip = normalizeClientIP(ip);
    const now = Date.now();
    requestsSinceCleanup++;
    if (requestsSinceCleanup >= cleanupInterval || (!ipRequests.has(ip) && ipRequests.size >= maxTrackedIPs)) {
      pruneExpired(now);
    }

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
  return normalizeClientIP(request.headers.get('x-real-ip') ?? '');
}
