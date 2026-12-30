"""Compresses the site's fonts for the web. Needs `pip install fonttools brotli`.

    python scripts/build-fonts.py path/to/folder-of-ttf-files

Every character is kept, in two files per font: the letters nearly every page uses, and `-more` with the
rest (accented letters beyond Western Europe, Cyrillic and so on), which browsers only download when a page
needs one of them. The unicode-range values in apps/web/app/globals.css must match COMMON.
"""

import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

SOURCE = Path(sys.argv[1])
OUT = Path(__file__).resolve().parent.parent / "apps/web/public/fonts"
COMMON = {
    *range(0x0000, 0x0100),
    *(0x0131, 0x0152, 0x0153, 0x02C6, 0x02DA, 0x02DC),
    *range(0x2000, 0x2070),
    *(0x20AC, 0x2122, 0x2212, 0x2215),
    *range(0x2190, 0x219A),
}


def save(path: Path, name: str, keep: set[int]) -> None:
    font = TTFont(path)
    options = subset.Options()
    options.layout_features = ["*"]
    options.name_IDs = ["*"]
    options.notdef_outline = True
    tool = subset.Subsetter(options)
    tool.populate(unicodes=keep)
    tool.subset(font)
    font.flavor = "woff2"
    font.save(OUT / f"{name}.woff2")
    print(f"{name}.woff2", (OUT / f"{name}.woff2").stat().st_size // 1024, "KB")


for path in sorted(SOURCE.glob("*.ttf")):
    every = set(TTFont(path).getBestCmap())
    save(path, path.stem, every & COMMON)
    save(path, f"{path.stem}-more", every - COMMON)
