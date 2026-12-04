"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useTheme } from 'next-themes';
import { Pause, Pencil, Trash2, Undo2, X } from 'lucide-react';
import { CHALK_COLORS, Z_INDEX } from '@/lib/designTokens';
import { cn } from '@/lib/utils';

const STORAGE_KEY = 'dhruv-doodle-strokes-v1';
const MAX_STORED_STROKES = 60;
const MAX_POINTS_PER_STROKE = 120;

type ColorIndex = 0 | 1 | 2 | 3;

interface NormalizedPoint {
  x: number;
  y: number;
}

interface DoodleStroke {
  color: ColorIndex;
  points: NormalizedPoint[];
}

interface SwatchDef {
  index: ColorIndex;
  label: string;
  color: string;
}

const DARK_CHALK_SWATCHES: readonly SwatchDef[] = [
  { index: 0, label: 'Chalk white', color: CHALK_COLORS.white },
  { index: 1, label: 'Chalk yellow', color: CHALK_COLORS.yellow },
  { index: 2, label: 'Chalk pink', color: CHALK_COLORS.pink },
  { index: 3, label: 'Chalk sky', color: CHALK_COLORS.blue },
];

const LIGHT_INK_SWATCHES: readonly SwatchDef[] = [
  { index: 0, label: 'Charcoal ink', color: '#1f2937' },
  { index: 1, label: 'Indigo ink', color: '#4f46e5' },
  { index: 2, label: 'Coral ink', color: '#e11d48' },
  { index: 3, label: 'Emerald ink', color: '#059669' },
];

const CANVAS_STYLE = { zIndex: Z_INDEX.nav - 1 } as const;
const TOOLBAR_STYLE = { zIndex: Z_INDEX.nav } as const;

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

function decimatePoints(points: NormalizedPoint[], maxPoints: number): NormalizedPoint[] {
  if (points.length <= maxPoints) return points;
  const result: NormalizedPoint[] = [];
  const step = (points.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i++) {
    const idx = i === maxPoints - 1 ? points.length - 1 : Math.round(i * step);
    result.push(points[idx]);
  }
  return result;
}

function loadStoredStrokes(): DoodleStroke[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const valid: DoodleStroke[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as { color?: unknown; points?: unknown };
      const color = rec.color;
      if (color !== 0 && color !== 1 && color !== 2 && color !== 3) continue;
      if (!Array.isArray(rec.points) || rec.points.length < 2) continue;
      const pts: NormalizedPoint[] = [];
      for (const p of rec.points) {
        if (!p || typeof p !== 'object') continue;
        const pt = p as { x?: unknown; y?: unknown };
        if (typeof pt.x !== 'number' || typeof pt.y !== 'number') continue;
        pts.push({ x: clamp01(pt.x), y: clamp01(pt.y) });
      }
      if (pts.length >= 2) {
        valid.push({ color, points: decimatePoints(pts, MAX_POINTS_PER_STROKE) });
      }
    }
    return valid.slice(-MAX_STORED_STROKES);
  } catch {
    return [];
  }
}

function saveStoredStrokes(strokes: readonly DoodleStroke[]): void {
  if (typeof window === 'undefined') return;
  try {
    const bounded = strokes.slice(-MAX_STORED_STROKES);
    if (bounded.length === 0) {
      window.sessionStorage.removeItem(STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(bounded));
    }
  } catch {
    // sessionStorage unavailable or quota exceeded; keep in-memory strokes.
  }
}

function traceSmoothPath(
  ctx: CanvasRenderingContext2D,
  points: readonly NormalizedPoint[],
  width: number,
  height: number,
): void {
  if (points.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x * width, points[0].y * height);
  if (points.length === 2) {
    ctx.lineTo(points[1].x * width, points[1].y * height);
    return;
  }
  for (let i = 1; i < points.length - 1; i++) {
    const x1 = points[i].x * width;
    const y1 = points[i].y * height;
    const midX = ((points[i].x + points[i + 1].x) / 2) * width;
    const midY = ((points[i].y + points[i + 1].y) / 2) * height;
    ctx.quadraticCurveTo(x1, y1, midX, midY);
  }
  const last = points[points.length - 1];
  ctx.lineTo(last.x * width, last.y * height);
}

function drawStroke(
  ctx: CanvasRenderingContext2D,
  stroke: DoodleStroke,
  width: number,
  height: number,
  isDark: boolean,
): void {
  const palette = isDark ? DARK_CHALK_SWATCHES : LIGHT_INK_SWATCHES;
  const color = palette[stroke.color]?.color ?? palette[0].color;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;

  if (isDark) {
    // Soft chalk dust halo + textured core stroke
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = 7;
    traceSmoothPath(ctx, stroke.points, width, height);
    ctx.stroke();

    ctx.globalAlpha = 0.86;
    ctx.lineWidth = 3.8;
    ctx.shadowColor = color;
    ctx.shadowBlur = 1.5;
    traceSmoothPath(ctx, stroke.points, width, height);
    ctx.stroke();
  } else {
    // Crisp ink pen on sketchbook paper
    ctx.globalAlpha = 0.92;
    ctx.lineWidth = 2.6;
    traceSmoothPath(ctx, stroke.points, width, height);
    ctx.stroke();
  }

  ctx.restore();
}

export interface SketchbookDoodleOverlayProps {
  open: boolean;
  onClose: () => void;
}

export default function SketchbookDoodleOverlay({ open, onClose }: SketchbookDoodleOverlayProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const swatches = isDark ? DARK_CHALK_SWATCHES : LIGHT_INK_SWATCHES;

  const [prevOpen, setPrevOpen] = useState(open);
  const [isDrawingMode, setIsDrawingMode] = useState(true);
  const [colorIndex, setColorIndex] = useState<ColorIndex>(0);
  const [strokes, setStrokes] = useState<DoodleStroke[]>(() => loadStoredStrokes());

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) setIsDrawingMode(true);
  }

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activeStrokeRef = useRef<DoodleStroke | null>(null);
  const strokesRef = useRef<DoodleStroke[]>(strokes);

  useEffect(() => {
    strokesRef.current = strokes;
    saveStoredStrokes(strokes);
  }, [strokes]);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    for (const stroke of strokesRef.current) {
      drawStroke(ctx, stroke, width, height, isDark);
    }
    if (activeStrokeRef.current) {
      drawStroke(ctx, activeStrokeRef.current, width, height, isDark);
    }
  }, [isDark]);

  // Redraw when opened, theme changes, strokes change, or viewport resizes.
  useEffect(() => {
    if (!open) return;
    redraw();
    window.addEventListener('resize', redraw);
    return () => window.removeEventListener('resize', redraw);
  }, [open, strokes, redraw]);

  // Escape exits doodle mode cleanly when no modal/dialog is open above it.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const getNormalizedPoint = useCallback((e: ReactPointerEvent<HTMLCanvasElement>): NormalizedPoint => {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    return {
      x: round4(clamp01(e.clientX / width)),
      y: round4(clamp01(e.clientY / height)),
    };
  }, []);

  const finishStroke = useCallback(() => {
    const active = activeStrokeRef.current;
    if (!active) return;
    activeStrokeRef.current = null;
    const finalized: DoodleStroke = {
      color: active.color,
      points: decimatePoints(active.points, MAX_POINTS_PER_STROKE),
    };
    setStrokes((prev) => [...prev, finalized].slice(-MAX_STORED_STROKES));
  }, []);

  const handlePointerDown = useCallback((e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingMode) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Synthetic or detached pointer events may reject capture.
    }
    const pt = getNormalizedPoint(e);
    activeStrokeRef.current = { color: colorIndex, points: [pt, pt] };
    redraw();
  }, [colorIndex, getNormalizedPoint, isDrawingMode, redraw]);

  const handlePointerMove = useCallback((e: ReactPointerEvent<HTMLCanvasElement>) => {
    const active = activeStrokeRef.current;
    if (!active) return;
    if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
      finishStroke();
      return;
    }
    const pt = getNormalizedPoint(e);
    const last = active.points[active.points.length - 1];
    const dx = (pt.x - last.x) * window.innerWidth;
    const dy = (pt.y - last.y) * window.innerHeight;
    if (dx * dx + dy * dy < 6) return;
    active.points.push(pt);
    redraw();
  }, [finishStroke, getNormalizedPoint, redraw]);

  const handleUndo = useCallback(() => {
    setStrokes((prev) => (prev.length > 0 ? prev.slice(0, -1) : prev));
  }, []);

  const handleClear = useCallback(() => {
    activeStrokeRef.current = null;
    setStrokes([]);
  }, []);

  if (!open) return null;

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-label={isDark ? 'Chalkboard doodle overlay' : 'Sketchbook ink doodle overlay'}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
        onLostPointerCapture={finishStroke}
        style={CANVAS_STYLE}
        className={cn(
          'fixed inset-0 h-[100dvh] w-full select-none',
          isDrawingMode ? 'pointer-events-auto touch-none cursor-crosshair' : 'pointer-events-none',
        )}
      />

      <div
        role="toolbar"
        aria-label="Doodle tools"
        style={TOOLBAR_STYLE}
        className={cn(
          'fixed bottom-4 left-4 md:bottom-6 md:left-[calc(var(--c-binding-w-md)+1.5rem)]',
          'flex items-center gap-1.5 rounded-full border-2 border-dashed border-[var(--c-grid)]/70',
          'bg-[var(--c-paper)]/95 px-2.5 py-1.5 text-[var(--c-ink)] shadow-sticker backdrop-blur-xs',
          'transition-colors motion-reduce:transition-none',
        )}
      >
        <button
          type="button"
          onClick={() => setIsDrawingMode((prev) => !prev)}
          aria-pressed={isDrawingMode}
          aria-label={isDrawingMode ? 'Pause drawing to interact with page' : 'Resume drawing'}
          title={isDrawingMode ? 'Pause drawing (interact with page)' : 'Resume drawing'}
          className={cn(
            'inline-flex h-8 items-center gap-1 rounded-full px-2.5 font-hand text-xs font-bold focus-ring',
            'transition-colors motion-reduce:transition-none',
            isDrawingMode
              ? 'bg-[var(--c-ink)] text-[var(--c-paper)]'
              : 'bg-[var(--c-ink)]/10 text-[var(--c-ink)] hover:bg-[var(--c-ink)]/15',
          )}
        >
          {isDrawingMode ? <Pencil size={13} aria-hidden="true" /> : <Pause size={13} aria-hidden="true" />}
          <span>{isDrawingMode ? (isDark ? 'Chalk' : 'Draw') : 'Paused'}</span>
        </button>

        <div className="mx-0.5 flex items-center gap-1" role="radiogroup" aria-label="Doodle color">
          {swatches.map((swatch) => {
            const selected = colorIndex === swatch.index;
            return (
              <button
                key={swatch.index}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={swatch.label}
                onClick={() => {
                  setColorIndex(swatch.index);
                  if (!isDrawingMode) setIsDrawingMode(true);
                }}
                className={cn(
                  'size-6 rounded-full border-2 transition-transform motion-reduce:transition-none focus-ring',
                  selected
                    ? 'scale-110 border-[var(--c-ink)] shadow-xs'
                    : 'border-transparent opacity-75 hover:opacity-100',
                )}
                style={{ backgroundColor: swatch.color }}
              />
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleUndo}
          disabled={strokes.length === 0}
          aria-label="Undo last stroke"
          title="Undo"
          className="inline-flex size-8 items-center justify-center rounded-full text-[var(--c-ink-muted)] hover:bg-[var(--c-ink)]/10 hover:text-[var(--c-ink)] disabled:opacity-35 focus-ring"
        >
          <Undo2 size={15} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={handleClear}
          disabled={strokes.length === 0}
          aria-label="Clear all doodles"
          title="Clear"
          className="inline-flex size-8 items-center justify-center rounded-full text-[var(--c-ink-muted)] hover:bg-[var(--c-ink)]/10 hover:text-[var(--c-ink)] disabled:opacity-35 focus-ring"
        >
          <Trash2 size={15} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close doodle mode (Escape)"
          title="Close (Esc)"
          className="inline-flex size-8 items-center justify-center rounded-full text-[var(--c-ink-muted)] hover:bg-[var(--c-ink)]/10 hover:text-[var(--c-ink)] focus-ring"
        >
          <X size={15} aria-hidden="true" />
        </button>
      </div>
    </>
  );
}
