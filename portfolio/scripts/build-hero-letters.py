"""Draws the home title ("Who is Dhruv?") as outlines for components/home/HeroTitle.tsx.

The letters come from Titan One (SIL Open Font License 1.1, https://fonts.google.com/specimen/Titan+One). Shipping the
eleven outlines the title needs costs about 3 KB of markup, so no display font is ever downloaded.

    python scripts/build-hero-letters.py path/to/TitanOne-Regular.ttf
"""
import json
import sys
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

LINES = ("Who", "is", "Dhruv?")
HEIGHT = 100  # cap height in SVG units
OUT = Path(__file__).resolve().parent.parent / "components" / "home" / "heroLetters.json"


def main():
    font = TTFont(sys.argv[1])
    glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
    scale = HEIGHT / font["OS/2"].sCapHeight
    lines = []
    for line in LINES:
        letters = []
        for char in line:
            name = cmap[ord(char)]
            pen = SVGPathPen(glyphs, ntos=lambda v: str(round(v)))
            glyphs[name].draw(TransformPen(pen, (scale, 0, 0, -scale, 0, HEIGHT)))
            letters.append({"char": char, "width": round(glyphs[name].width * scale), "d": pen.getCommands()})
        lines.append(letters)
    OUT.write_text(json.dumps(lines, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print(OUT.name, OUT.stat().st_size, "B")


if __name__ == "__main__":
    main()
