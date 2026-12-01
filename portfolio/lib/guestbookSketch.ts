/**
 * Guestbook mini-sketch codec, RDP simplification, and strict validation.
 *
 * Wire format: `0:12,40 18,32 29,30;1:60,20 65,45 72,22`
 *   - Strokes separated by `;`
 *   - Each stroke is `<paletteIndex>:<x>,<y> <x>,<y> ...`
 *   - Virtual canvas: 160 × 80 integer grid
 *   - Palette indices: 0..3 (mapped client-side to theme-aware strokes)
 *
 * Pure, dependency-free, safe on both server and client. Zero base64,
 * zero raw SVG/HTML strings, strict caps on stroke/point/wire length.
 */

export const SKETCH_WIDTH = 160;
export const SKETCH_HEIGHT = 80;
export const MAX_SKETCH_STROKES = 12;
export const MAX_POINTS_PER_STROKE = 40;
export const MAX_SKETCH_LENGTH = 1_800;

export type GuestbookSketchColor = 0 | 1 | 2 | 3;

export interface GuestbookSketchPoint {
  readonly x: number;
  readonly y: number;
}

export interface GuestbookSketchStroke {
  readonly color: GuestbookSketchColor;
  readonly points: readonly GuestbookSketchPoint[];
}

export const GUESTBOOK_SKETCH_PALETTE: readonly {
  readonly index: GuestbookSketchColor;
  readonly label: string;
  readonly color: string;
  readonly swatchBg: string;
}[] = [
  { index: 0, label: 'Ink', color: 'var(--c-ink)', swatchBg: 'var(--c-ink)' },
  { index: 1, label: 'Coral rose', color: '#e11d48', swatchBg: '#e11d48' },
  { index: 2, label: 'Indigo', color: '#4f46e5', swatchBg: '#4f46e5' },
  { index: 3, label: 'Emerald', color: '#059669', swatchBg: '#059669' },
] as const;

const SKETCH_WIRE_REGEX =
  /^[0-3]:\d{1,3},\d{1,2}(?: \d{1,3},\d{1,2})+(?:;[0-3]:\d{1,3},\d{1,2}(?: \d{1,3},\d{1,2})+)*$/;

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function quantizePoint(p: GuestbookSketchPoint): GuestbookSketchPoint {
  return {
    x: clampInt(p.x, 0, SKETCH_WIDTH),
    y: clampInt(p.y, 0, SKETCH_HEIGHT),
  };
}

function perpendicularDistance(
  p: GuestbookSketchPoint,
  start: GuestbookSketchPoint,
  end: GuestbookSketchPoint,
): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    return Math.hypot(p.x - start.x, p.y - start.y);
  }
  const t = Math.max(0, Math.min(1, ((p.x - start.x) * dx + (p.y - start.y) * dy) / lenSq));
  const projX = start.x + t * dx;
  const projY = start.y + t * dy;
  return Math.hypot(p.x - projX, p.y - projY);
}

function rdp(points: readonly GuestbookSketchPoint[], epsilon: number): GuestbookSketchPoint[] {
  if (points.length <= 2) return [...points];

  let maxDist = -1;
  let maxIdx = 0;
  const first = points[0];
  const last = points[points.length - 1];

  for (let i = 1; i < points.length - 1; i++) {
    const dist = perpendicularDistance(points[i], first, last);
    if (dist > maxDist) {
      maxDist = dist;
      maxIdx = i;
    }
  }

  if (maxDist > epsilon) {
    const left = rdp(points.slice(0, maxIdx + 1), epsilon);
    const right = rdp(points.slice(maxIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }

  return [first, last];
}

function capPointCount(points: readonly GuestbookSketchPoint[], maxPoints: number): GuestbookSketchPoint[] {
  if (points.length <= maxPoints) return [...points];
  const result: GuestbookSketchPoint[] = [];
  const step = (points.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i++) {
    const idx = i === maxPoints - 1 ? points.length - 1 : Math.round(i * step);
    result.push(points[idx]);
  }
  return result;
}

/**
 * Ramer–Douglas–Peucker polyline simplification + quantization to the
 * 160×80 integer grid, capped at `MAX_POINTS_PER_STROKE` (40) points.
 */
export function simplifyPoints(
  points: readonly GuestbookSketchPoint[],
  epsilon = 1.5,
): GuestbookSketchPoint[] {
  if (points.length === 0) return [];
  if (points.length === 1) return [quantizePoint(points[0])];

  const simplified = rdp(points, Math.max(0, epsilon));
  const capped = capPointCount(simplified, MAX_POINTS_PER_STROKE);
  const quantized = capped.map(quantizePoint);

  // Deduplicate consecutive identical integer coordinates, while preserving
  // a 2-point stroke (e.g., a dot) when all points collapse to the same pixel.
  const deduped: GuestbookSketchPoint[] = [quantized[0]];
  for (let i = 1; i < quantized.length; i++) {
    const prev = deduped[deduped.length - 1];
    if (quantized[i].x !== prev.x || quantized[i].y !== prev.y) {
      deduped.push(quantized[i]);
    }
  }
  if (deduped.length === 1) {
    deduped.push({ ...deduped[0] });
  }
  return deduped;
}

function normalizeColor(color: number): GuestbookSketchColor {
  const clamped = clampInt(color, 0, 3);
  return clamped as GuestbookSketchColor;
}

/**
 * Encode strokes into the compact quantized wire format.
 * Enforces `MAX_SKETCH_STROKES`, `MAX_POINTS_PER_STROKE`, and `MAX_SKETCH_LENGTH`.
 * Returns `''` when no valid strokes remain.
 */
export function encodeGuestbookSketch(strokes: readonly GuestbookSketchStroke[]): string {
  const encodedStrokes: string[] = [];
  let totalLength = 0;

  for (const stroke of strokes) {
    if (encodedStrokes.length >= MAX_SKETCH_STROKES) break;
    if (!stroke || stroke.points.length < 2) continue;

    const simplified = simplifyPoints(stroke.points);
    if (simplified.length < 2) continue;

    const color = normalizeColor(stroke.color);
    const serialized = `${color}:${simplified.map((p) => `${p.x},${p.y}`).join(' ')}`;
    const nextLength = totalLength + (encodedStrokes.length > 0 ? 1 : 0) + serialized.length;
    if (nextLength > MAX_SKETCH_LENGTH) break;

    encodedStrokes.push(serialized);
    totalLength = nextLength;
  }

  return encodedStrokes.join(';');
}

/**
 * Strictly parse and validate a guestbook sketch wire string.
 * Returns `null` for empty, malformed, out-of-bounds, or over-limit input.
 */
export function parseGuestbookSketch(raw: unknown): GuestbookSketchStroke[] | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_SKETCH_LENGTH) return null;
  if (!SKETCH_WIRE_REGEX.test(trimmed)) return null;

  const strokeParts = trimmed.split(';');
  if (strokeParts.length === 0 || strokeParts.length > MAX_SKETCH_STROKES) return null;

  const strokes: GuestbookSketchStroke[] = [];

  for (const strokePart of strokeParts) {
    const colonIdx = strokePart.indexOf(':');
    if (colonIdx !== 1) return null;

    const colorNum = Number(strokePart.slice(0, 1));
    if (!Number.isInteger(colorNum) || colorNum < 0 || colorNum > 3) return null;

    const pointTokens = strokePart.slice(2).split(' ');
    if (pointTokens.length < 2 || pointTokens.length > MAX_POINTS_PER_STROKE) return null;

    const points: GuestbookSketchPoint[] = [];
    for (const token of pointTokens) {
      const commaIdx = token.indexOf(',');
      if (commaIdx <= 0 || commaIdx === token.length - 1) return null;

      const x = Number(token.slice(0, commaIdx));
      const y = Number(token.slice(commaIdx + 1));
      if (
        !Number.isInteger(x) ||
        !Number.isInteger(y) ||
        x < 0 ||
        x > SKETCH_WIDTH ||
        y < 0 ||
        y > SKETCH_HEIGHT
      ) {
        return null;
      }
      points.push({ x, y });
    }

    strokes.push({
      color: colorNum as GuestbookSketchColor,
      points,
    });
  }

  return strokes;
}

/** Boolean predicate for whether a value is a valid guestbook sketch wire string. */
export function isValidGuestbookSketch(raw: unknown): boolean {
  return parseGuestbookSketch(raw) !== null;
}
