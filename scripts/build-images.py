"""Makes phone-sized copies of the sample pictures.

Run after adding or changing anything in apps/web/public/images:
    python scripts/build-images.py
The widths must match apps/web/lib/picture.ts.
"""

from pathlib import Path

from PIL import Image

IMAGES = Path(__file__).resolve().parent.parent / "apps/web/public/images"
OUT = IMAGES / "sized"
JOBS = [
    ("seed_hero_*.jpg", (400, 700, 1000)),
    ("seed_product_*.jpg", (400, 700, 1000)),
    ("rooms/*.webp", (480, 800, 1120)),
]

OUT.mkdir(exist_ok=True)
for pattern, widths in JOBS:
    for source in sorted(IMAGES.glob(pattern)):
        with Image.open(source) as original:
            picture = original.convert("RGB")
        for width in widths:
            height = round(picture.height * width / picture.width)
            small = picture.resize((width, height), Image.Resampling.LANCZOS)
            small.save(OUT / f"{source.stem}-{width}.webp", quality=76, method=6)
print(f"{len(list(OUT.glob('*.webp')))} pictures in {OUT}")
