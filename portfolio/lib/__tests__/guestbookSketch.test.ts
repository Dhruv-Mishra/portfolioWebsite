import { describe, expect, it } from 'vitest';
import {
  MAX_POINTS_PER_STROKE,
  MAX_SKETCH_LENGTH,
  MAX_SKETCH_STROKES,
  SKETCH_HEIGHT,
  SKETCH_WIDTH,
  encodeGuestbookSketch,
  isValidGuestbookSketch,
  parseGuestbookSketch,
  simplifyPoints,
  type GuestbookSketchStroke,
} from '@/lib/guestbookSketch';

describe('simplifyPoints', () => {
  it('collapses collinear intermediate points while preserving sharp corners', () => {
    const collinear = Array.from({ length: 20 }, (_, i) => ({ x: i * 5, y: 40 }));
    expect(simplifyPoints(collinear)).toEqual([
      { x: 0, y: 40 },
      { x: 95, y: 40 },
    ]);

    const corner = [
      { x: 10, y: 70 },
      { x: 40, y: 70 },
      { x: 80, y: 10 },
      { x: 120, y: 70 },
    ];
    const simplified = simplifyPoints(corner);
    expect(simplified.length).toBeGreaterThanOrEqual(3);
    expect(simplified[0]).toEqual({ x: 10, y: 70 });
    expect(simplified[simplified.length - 1]).toEqual({ x: 120, y: 70 });
    expect(simplified).toContainEqual({ x: 80, y: 10 });
  });

  it('clamps and quantizes coordinates to the 160x80 integer grid and caps at 40 points', () => {
    const zigzag = Array.from({ length: 90 }, (_, i) => ({
      x: i * 2.5 - 10,
      y: i % 2 === 0 ? -5 : 95.4,
    }));
    const simplified = simplifyPoints(zigzag, 0.1);
    expect(simplified.length).toBeLessThanOrEqual(MAX_POINTS_PER_STROKE);
    for (const pt of simplified) {
      expect(Number.isInteger(pt.x)).toBe(true);
      expect(Number.isInteger(pt.y)).toBe(true);
      expect(pt.x).toBeGreaterThanOrEqual(0);
      expect(pt.x).toBeLessThanOrEqual(SKETCH_WIDTH);
      expect(pt.y).toBeGreaterThanOrEqual(0);
      expect(pt.y).toBeLessThanOrEqual(SKETCH_HEIGHT);
    }
  });
});

describe('encodeGuestbookSketch & parseGuestbookSketch', () => {
  it('round-trips multi-stroke sketches across all 4 palette indices', () => {
    const strokes: GuestbookSketchStroke[] = [
      { color: 0, points: [{ x: 12, y: 40 }, { x: 18, y: 32 }, { x: 29, y: 30 }] },
      { color: 1, points: [{ x: 60, y: 20 }, { x: 65, y: 45 }, { x: 72, y: 22 }] },
      { color: 2, points: [{ x: 0, y: 0 }, { x: SKETCH_WIDTH, y: SKETCH_HEIGHT }] },
      { color: 3, points: [{ x: 100, y: 10 }, { x: 110, y: 50 }, { x: 130, y: 15 }] },
    ];
    const encoded = encodeGuestbookSketch(strokes);
    expect(encoded).toBe('0:12,40 18,32 29,30;1:60,20 65,45 72,22;2:0,0 160,80;3:100,10 110,50 130,15');
    expect(isValidGuestbookSketch(encoded)).toBe(true);
    expect(parseGuestbookSketch(encoded)).toEqual(strokes);
  });

  it('caps encoded strokes at MAX_SKETCH_STROKES', () => {
    const manyStrokes: GuestbookSketchStroke[] = Array.from({ length: MAX_SKETCH_STROKES + 5 }, (_, i) => ({
      color: (i % 4) as 0 | 1 | 2 | 3,
      points: [{ x: 10, y: 10 }, { x: 20 + i, y: 30 }],
    }));
    const encoded = encodeGuestbookSketch(manyStrokes);
    const parsed = parseGuestbookSketch(encoded);
    expect(parsed).toHaveLength(MAX_SKETCH_STROKES);
  });

  const tooManyStrokes = Array.from({ length: MAX_SKETCH_STROKES + 1 }, () => '0:1,1 2,2').join(';');
  const tooManyPoints = `0:${Array.from({ length: MAX_POINTS_PER_STROKE + 1 }, (_, i) => `${i},10`).join(' ')}`;
  const overLength = `0:${Array.from({ length: 400 }, () => '100,40').join(' ')}`;

  it.each([
    ['empty string', ''],
    ['whitespace only', '   \n  '],
    ['null', null],
    ['undefined', undefined],
    ['number', 42],
    ['object', { color: 0 }],
    ['x > 160', '0:10,10 161,20'],
    ['y > 80', '0:10,10 20,81'],
    ['negative x', '0:-1,10 20,20'],
    ['negative y', '0:10,-5 20,20'],
    ['float coordinate', '0:10.5,10 20,20'],
    ['invalid palette index 4', '4:10,10 20,20'],
    ['named color palette', 'red:10,10 20,20'],
    ['single point stroke', '0:10,10'],
    ['>12 strokes', tooManyStrokes],
    ['>40 points in a stroke', tooManyPoints],
    ['>1800 chars', overLength],
    ['script tag injection', '<script>alert(1)</script>'],
    ['svg onload injection', '0:10,10 20,20"><svg onload=alert(1)>'],
    ['javascript URI', 'javascript:alert(1)'],
    ['trailing semicolon', '0:10,10 20,20;'],
  ])('rejects invalid input: %s', (_label, payload) => {
    expect(parseGuestbookSketch(payload)).toBeNull();
    expect(isValidGuestbookSketch(payload)).toBe(false);
  });

  it('rejects strings exceeding MAX_SKETCH_LENGTH even with valid syntax shape', () => {
    // 12 strokes × ~160 chars > 1800 chars
    const longStroke = `0:${Array.from({ length: 30 }, (_, i) => `${100 + i},${10 + i}`).join(' ')}`;
    const giant = Array.from({ length: MAX_SKETCH_STROKES }, () => longStroke).join(';');
    expect(giant.length).toBeGreaterThan(MAX_SKETCH_LENGTH);
    expect(parseGuestbookSketch(giant)).toBeNull();
  });
});
