"""Draws the page-title font: Titan One redrawn with the same unsteady hand as the home title (build-hero-letters.py).

Only the letters the titles use are kept, so the file stays at a few KB. Titan One is under the SIL Open Font License 1.1,
which asks for a new name on modified versions and for the licence to travel with them (app/fonts/sketch-letters-OFL.txt).
Add a title's letters to TITLES and run it again:

    python scripts/build-title-font.py path/to/TitanOne-Regular.ttf
"""
import importlib.util
import random
import sys
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "app" / "fonts" / "sketch-letters.woff2"
TITLES = ("My Projects", "Engineering Notes", "Guestbook", "The Sticker Drawer", "Settings", "Pass me a note", "About me", "404")
CAP = 700  # cap height in font units
SEED = 7

spec = importlib.util.spec_from_file_location("hero", HERE / "build-hero-letters.py")
hero = importlib.util.module_from_spec(spec)
spec.loader.exec_module(hero)


def outline(contours, rng):
    """The contours redrawn by hand, as a TrueType glyph."""
    pen = TTGlyphPen(None)
    unit = CAP / hero.HEIGHT
    for contour in contours:
        stops = hero.stops(contour, rng)
        flip = [(round(x * unit), round((hero.HEIGHT - y) * unit)) for x, y in stops]
        # Off-curve points only: TrueType puts the on-curve points halfway between them, which is how the pen rounds corners.
        pen.qCurveTo(*flip, None)
        pen.closePath()
    return pen.glyph()


def main():
    font = TTFont(sys.argv[1])
    glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
    scale = hero.HEIGHT / font["OS/2"].sCapHeight
    rng = random.Random(SEED)
    characters = sorted(set("".join(TITLES)))
    names = {char: cmap[ord(char)] for char in characters}
    unit = CAP / hero.HEIGHT
    built = {".notdef": TTGlyphPen(None).glyph()}
    metrics = {".notdef": (CAP // 2, 0)}
    for char, name in names.items():
        built[name] = outline(hero.polylines(glyphs, name, scale), rng)
        metrics[name] = (round(glyphs[name].width * scale * unit), 0)
    builder = FontBuilder(1000, isTTF=True)
    builder.setupGlyphOrder(list(built))
    builder.setupCharacterMap({ord(char): name for char, name in names.items()})
    builder.setupGlyf(built)
    builder.setupHorizontalMetrics({name: (width, built[name].xMin if built[name].numberOfContours else 0) for name, (width, _) in metrics.items()})
    builder.setupHorizontalHeader(ascent=820, descent=-220)
    builder.setupNameTable({"familyName": "Sketch Letters", "styleName": "Regular", "licenseDescription": "SIL Open Font License 1.1", "copyright": "Redrawn from Titan One, Copyright (c) 2011 Rodrigo Fuenzalida"})
    builder.setupOS2(sTypoAscender=820, sTypoDescender=-220, usWinAscent=900, usWinDescent=260, sCapHeight=CAP)
    builder.setupPost(keepGlyphNames=False)
    builder.font.flavor = "woff2"
    builder.save(OUT)
    print(OUT.name, OUT.stat().st_size, "B", len(characters), "characters")


if __name__ == "__main__":
    main()
