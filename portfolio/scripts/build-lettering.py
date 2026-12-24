"""Draws the page titles as hand-drawn outlines for components/ui/Lettering.tsx, one file per page in components/ui/titles.

The letters start from Titan One (SIL Open Font License 1.1, https://fonts.google.com/specimen/Titan+One). Each outline
is walked in short steps, nudged off course by a fraction of a pen's width and joined up again with curves, so it reads
as lettering drawn by hand and not as a typeface. No display font is ever downloaded.

The home title is set by hand. The others are spaced by measuring: each letter is turned and dropped first, then slid
left until its outline just crosses the one before it, so round, straight and open letters all sit equally tight.

    python scripts/build-lettering.py path/to/TitanOne-Regular.ttf
"""
import json
import math
import random
import sys
from pathlib import Path

from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.ttLib import TTFont

HEIGHT = 100  # cap height in SVG units
STEP = 11  # distance between points along an outline
WOBBLE = 1.2  # how far a point strays, as a standard deviation
SEED = 4
OUT = Path(__file__).resolve().parent.parent / "components" / "ui" / "titles"
PAD = 14  # room round each letter; matches PAD in Lettering.tsx

"""A word is (text, tone, size, tuck, rise): size and tuck (how far it slides over the word before it, or away from it if negative) are shares of the
title's size, and rise lifts a small word off the baseline by a share of its own height."""
TITLES = {
    "projects": [[("My", "blue", 0.62, 0, 0.42), ("Projects", "yellow", 1, -0.05, 0)]],
    "notes": [[("Engineering", "coral", 0.8, 0, 0)], [("Notes", "blue", 1, 0, 0)]],
    "guestbook": [[("Guest", "coral", 1, 0, 0), ("book", "yellow", 1, 0.13, 0)]],
    "stickers": [[("The", "blue", 0.58, 0, 0.5), ("Sticker", "coral", 1, 0, 0)], [("Drawer", "yellow", 1, 0, 0)]],
    "settings": [[("Settings", "blue", 1, 0, 0)]],
    "chat": [[("Pass", "coral", 1, 0, 0), ("me a", "yellow", 0.62, -0.1, 0.16), ("note", "blue", 1, -0.1, 0)]],
    "about": [[("About", "coral", 1, 0, 0), ("me", "blue", 0.78, -0.12, 0)]],
    "missing": [[("4", "coral", 1, 0, 0), ("0", "yellow", 1, 0.13, 0), ("4", "blue", 1, 0.13, 0)]],
}
HOME = [
    [("Who", "coral", 0.92, 0, 0), ("is", "blue", 0.54, 0.36, 0)],
    [("Dhruv?", "yellow", 1, 0, 0)],
]
"""Per letter: turn in degrees, how far it sits below the line, and how far it slides toward the letter before it."""
HOME_SETTING = [
    (-6, 2, 0), (3, -3, 9), (-2, 4, 3),
    (-5, 0, 0), (6, 3, 0),
    (-3, 0, 0), (4, -4, 0), (-4, 3, 2), (3, -2, 11), (-3, 2, 4), (8, -3, 9),
]
SWING = [(-5, 1), (3, -3), (-2, 3), (4, -1), (-4, 2), (5, -3), (-3, 0), (2, 3)]
OVERLAP = 5  # how far neighbouring outlines cross; the pen line is 4.5 wide
BAND = 4  # height of the strips in which neighbours are compared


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


def turned(contours, width, turn, sit):
    """The contours as CSS places them: turned about the foot of the letter and dropped."""
    a, cx, cy = math.radians(turn), width / 2, HEIGHT * 1.28 * 0.88 - PAD
    drop = sit / 100 * (HEIGHT + PAD * 2)
    return [
        [((x - cx) * math.cos(a) - (y - cy) * math.sin(a) + cx, (x - cx) * math.sin(a) + (y - cy) * math.cos(a) + cy + drop) for x, y in contour]
        for contour in contours
    ]


def edges(contours, side):
    """The outermost x in each strip, on the left (min) or right (max), widened by a strip so corners count too."""
    found = {}
    for contour in contours:
        for (x1, y1), (x2, y2) in zip(contour, contour[1:] + contour[:1]):
            steps = max(1, int(math.dist((x1, y1), (x2, y2)) / 2))
            for k in range(steps + 1):
                x, band = x1 + (x2 - x1) * k / steps, int((y1 + (y2 - y1) * k / steps) // BAND)
                for b in (band - 1, band, band + 1):
                    found[b] = side(found.get(b, x), x)
    return found


def slide(before, before_width, after):
    """How far a letter moves toward the one before it so that their outlines cross by OVERLAP."""
    right, left = edges(before, max), edges(after, min)
    shared = right.keys() & left.keys()
    return min(before_width - right[b] + left[b] for b in shared) + OVERLAP - 0.16 * PAD if shared else 0


def build(rows, setting, font, rng):
    glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
    scale = HEIGHT / font["OS/2"].sCapHeight
    index, out = 0, []
    for row in rows:
        words = []
        for text, tone, size, tuck, rise in row:
            letters, before = [], None
            for char in text:
                if char == " ":
                    letters[-1]["gap"] = 1
                    before = None
                    continue
                name = cmap[ord(char)]
                width = round(glyphs[name].width * scale)
                contours = polylines(glyphs, name, scale)
                if setting:
                    turn, sit, kern = setting[index]
                else:
                    turn, sit = SWING[index % len(SWING)]
                    placed = turned(contours, width, turn, sit)
                    kern = round(slide(before[0], before[1], placed)) if before else 0
                    before = (placed, width)
                letters.append({"width": width, "turn": turn, "sit": sit, "kern": kern, "d": "".join(drawn(contour, rng) for contour in contours)})
                index += 1
            words.append({"tone": tone, "size": size, "tuck": tuck, "rise": rise, "letters": letters})
        out.append(words)
    return out


def row_width(row):
    """In shares of the title's size, so a page can shrink its title to fit a phone."""
    return sum(w["size"] * sum(l["width"] - l["kern"] + 36 * l.get("gap", 0) for l in w["letters"]) / HEIGHT - w["tuck"] for w in row)


def main():
    font = TTFont(sys.argv[1])
    OUT.mkdir(exist_ok=True)
    for name, rows in {"home": HOME, **TITLES}.items():
        built = build(rows, HOME_SETTING if name == "home" else None, font, random.Random(SEED))
        text = " ".join(word[0] for row in rows for word in row)
        text = {"guestbook": "Guestbook", "missing": "404", "home": "Who is Dhruv?"}.get(name, text)
        data = {"text": text, "widest": round(max(map(row_width, built)), 2), "rows": built}
        path = OUT / f"{name}.json"
        path.write_text(json.dumps(data, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
        print(path.name, path.stat().st_size, "B", data["widest"], [[l["kern"] for l in w["letters"]] for row in built for w in row])


if __name__ == "__main__":
    main()
