"""Draws the home title ("Who is Dhruv?") as hand-drawn outlines for components/home/HeroTitle.tsx.

The letters start from Titan One (SIL Open Font License 1.1, https://fonts.google.com/specimen/Titan+One). Each outline
is walked in short steps, nudged off course by a fraction of a pen's width and joined up again with curves, so it reads
as lettering drawn by hand and not as a typeface. Shipping the eleven outlines costs about 4 KB of markup before
compression, and no display font is ever downloaded.

    python scripts/build-hero-letters.py path/to/TitanOne-Regular.ttf
"""
import json
import math
import random
import sys
from pathlib import Path

from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.ttLib import TTFont

LINES = ("Who", "is", "Dhruv?")
HEIGHT = 100  # cap height in SVG units
STEP = 11  # distance between points along an outline
WOBBLE = 1.2  # how far a point strays, as a standard deviation
SEED = 4
OUT = Path(__file__).resolve().parent.parent / "components" / "home" / "heroLetters.json"


def midpoint(a, b):
    return ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)


def polylines(glyphs, name, scale):
    """The glyph's contours as dense polylines, in SVG space."""
    pen = DecomposingRecordingPen(glyphs)
    glyphs[name].draw(pen)
    contours = []
    for op, args in pen.value:
        points = [(x * scale, HEIGHT - y * scale) for x, y in args]
        if op == "moveTo":
            contours.append(points)
        elif op == "lineTo":
            contours[-1] += points
        elif op == "qCurveTo":
            *controls, end = points
            for i, control in enumerate(controls):
                start = contours[-1][-1]
                stop = end if i == len(controls) - 1 else midpoint(control, controls[i + 1])
                contours[-1] += [
                    tuple((1 - t) ** 2 * a + 2 * t * (1 - t) * b + t * t * c for a, b, c in zip(start, control, stop))
                    for t in (k / 8 for k in range(1, 9))
                ]
    return contours


def stops(contour, rng):
    """Evenly spaced points along a contour, each nudged off course."""
    points = contour + contour[:1]
    lengths = [math.dist(a, b) for a, b in zip(points, points[1:])]
    count = max(6, round(sum(lengths) / STEP))
    spacing, walked, segment, placed = sum(lengths) / count, 0, 0, []
    for i in range(count):
        while walked + lengths[segment] < i * spacing:
            walked += lengths[segment]
            segment += 1
        t = (i * spacing - walked) / (lengths[segment] or 1)
        placed.append(tuple(a + (b - a) * t + rng.gauss(0, WOBBLE) for a, b in zip(points[segment], points[segment + 1])))
    return placed


def drawn(contour, rng):
    """One contour redrawn by hand, as a closed run of relative quadratic curves through rounded points."""
    points = stops(contour, rng)
    x, y = map(round, midpoint(points[-1], points[0]))
    path, curves = f"M{x} {y}q", []
    for control, following in zip(points, points[1:] + points[:1]):
        end = tuple(map(round, midpoint(control, following)))
        curves.append(f"{round(control[0]) - x} {round(control[1]) - y} {end[0] - x} {end[1] - y}")
        x, y = end
    return path + " ".join(curves).replace(" -", "-") + "z"


def main():
    font = TTFont(sys.argv[1])
    glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
    scale = HEIGHT / font["OS/2"].sCapHeight
    rng = random.Random(SEED)
    lines = [
        [
            {
                "char": char,
                "width": round(glyphs[cmap[ord(char)]].width * scale),
                "d": "".join(drawn(contour, rng) for contour in polylines(glyphs, cmap[ord(char)], scale)),
            }
            for char in line
        ]
        for line in LINES
    ]
    OUT.write_text(json.dumps(lines, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print(OUT.name, OUT.stat().st_size, "B")


if __name__ == "__main__":
    main()
