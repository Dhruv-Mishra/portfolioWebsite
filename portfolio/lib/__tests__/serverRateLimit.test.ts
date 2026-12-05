import { afterEach, describe, expect, it, vi } from 'vitest';

import { createServerRateLimiter, getClientIP, normalizeClientIP } from '@/lib/serverRateLimit';

function requestWithHeaders(values: Record<string, string>) {
  const headers = new Headers(values);
  return { headers };
}

describe('getClientIP', () => {
  it('prefers the address normalized by the trusted reverse proxy', () => {
    const request = requestWithHeaders({
      'x-real-ip': '203.0.113.8',
      'x-forwarded-for': '198.51.100.7, 192.0.2.4',
    });

    expect(getClientIP(request)).toBe('203.0.113.8');
  });

  it('ignores client-controlled forwarded addresses when no normalized header exists', () => {
    const request = requestWithHeaders({
      'x-forwarded-for': '198.51.100.7, 192.0.2.4',
    });

    expect(getClientIP(request)).toBe('unknown');
  });

  it('returns a stable fallback when no address is available', () => {
    expect(getClientIP(requestWithHeaders({}))).toBe('unknown');
  });
});

describe('client IP normalization', () => {
  it.each([
    ['::ffff:203.0.113.8', '203.0.113.8'],
    ['0:0:0:0:0:FFFF:cb00:7108', '203.0.113.8'],
    ['2001:DB8:1234:5678::1', '2001:0db8:1234:5678::/64'],
    ['2001:db8:1234:5678:abcd:ef01:2345:6789', '2001:0db8:1234:5678::/64'],
    ['::1', '0000:0000:0000:0000::/64'],
    ['fe80::1%eth0', 'fe80:0000:0000:0000::/64'],
    ['64:ff9b::203.0.113.8', '0064:ff9b:0000:0000::/64'],
    [' 203.0.113.8 ', '203.0.113.8'],
    ['not-an-ip', 'not-an-ip'],
    ['', 'unknown'],
  ])('normalizes %s to %s', (raw, normalized) => {
    expect(normalizeClientIP(raw)).toBe(normalized);
    expect(getClientIP(requestWithHeaders({ 'x-real-ip': raw }))).toBe(normalized);
    expect(normalizeClientIP(normalized)).toBe(normalized);
  });

  it('shares a budget across a /64 and IPv4-mapped addresses without merging other /64s', () => {
    const limiter = createServerRateLimiter({ maxRequests: 1, windowMs: 60_000 });
    expect(limiter.check('2001:db8:1:2::1').limited).toBe(false);
    expect(limiter.check('2001:0DB8:0001:0002::abcd').limited).toBe(true);
    expect(limiter.check('2001:db8:1:3::1').limited).toBe(false);
    expect(limiter.check('::ffff:203.0.113.8').limited).toBe(false);
    expect(limiter.check('203.0.113.8').limited).toBe(true);
  });
});

describe('rate limiter capacity', () => {
  afterEach(() => vi.useRealTimers());

  it('preserves live counters and shares one overflow budget across new keys', () => {
    vi.useFakeTimers();
    const limiter = createServerRateLimiter({ maxRequests: 2, windowMs: 60_000, maxTrackedIPs: 2, cleanupInterval: 50 });

    expect(limiter.check('first').limited).toBe(false);
    expect(limiter.check('first').limited).toBe(false);
    expect(limiter.check('second').limited).toBe(false);
    expect(limiter.check('second').limited).toBe(false);
    expect(limiter.check('overflow-a').limited).toBe(false);
    expect(limiter.check('overflow-b').limited).toBe(false);
    for (let index = 0; index < 100; index++) {
      expect(limiter.check(`new-${index}`)).toEqual({ limited: true, retryAfter: 60 });
    }
    expect(limiter.check('first').limited).toBe(true);
    expect(limiter.check('second').limited).toBe(true);

    vi.advanceTimersByTime(60_000);
    expect(limiter.check('first').limited).toBe(false);
    expect(limiter.check('second').limited).toBe(false);
    expect(limiter.check('overflow-c').limited).toBe(false);
    expect(limiter.check('overflow-d').limited).toBe(false);
    expect(limiter.check('overflow-e').limited).toBe(true);
  });

  it.each([1, 50])('throttles full-table sweeps to once per second (cleanup interval %s)', (cleanupInterval) => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const limiter = createServerRateLimiter({ maxRequests: 1, windowMs: 1_500, maxTrackedIPs: 1, cleanupInterval });
    expect(limiter.check('tracked').limited).toBe(false);
    vi.advanceTimersByTime(1_000);
    expect(limiter.check('overflow').limited).toBe(false);
    vi.advanceTimersByTime(500);
    // The tracked key has expired, but the sweep at 1,000 ms is still throttled.
    for (let index = 0; index < 100; index++) {
      expect(limiter.check(`new-${index}`)).toEqual({ limited: true, retryAfter: 1 });
    }
    vi.advanceTimersByTime(500);
    expect(limiter.check('new').limited).toBe(false);
    expect(limiter.check('new').limited).toBe(true);
  });

  it('reclaims stale per-IP buckets before using overflow', () => {
    vi.useFakeTimers();
    const limiter = createServerRateLimiter({ maxRequests: 1, windowMs: 60_000, maxTrackedIPs: 1 });
    limiter.check('stale');
    vi.advanceTimersByTime(30_000);
    limiter.check('overflow');
    vi.advanceTimersByTime(30_000);

    expect(limiter.check('new').limited).toBe(false);
    expect(limiter.check('new').limited).toBe(true);
    expect(limiter.check('another').limited).toBe(true);
  });
});
