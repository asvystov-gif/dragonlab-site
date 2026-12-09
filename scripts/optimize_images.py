"""Convert original photos to web-ready WebP files and strip all metadata (EXIF/GPS).

Usage: python scripts/optimize_images.py media/originals web/public/img --widths 480 960 1600
"""
import argparse
from pathlib import Path

from PIL import Image, ImageOps

EXTS = {".jpg", ".jpeg", ".png", ".heic", ".webp"}


def process(src: Path, out_dir: Path, widths: list[int], quality: int) -> None:
    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")  # apply rotation, then drop EXIF
        for w in widths:
            if im.width < w and w != widths[0]:
                continue
            copy = im.copy()
            copy.thumbnail((w, w * 4))
            dest = out_dir / f"{src.stem}-{w}.webp"
            copy.save(dest, "WEBP", quality=quality, method=6)  # saved without metadata
            print(f"{src.name} -> {dest.name} ({copy.width}x{copy.height})")


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("src", type=Path)
    p.add_argument("dest", type=Path)
    p.add_argument("--widths", type=int, nargs="+", default=[480, 960, 1600])
    p.add_argument("--quality", type=int, default=80)
    a = p.parse_args()
    a.dest.mkdir(parents=True, exist_ok=True)
    for f in sorted(a.src.iterdir()):
        if f.suffix.lower() in EXTS:
            process(f, a.dest, sorted(a.widths), a.quality)


if __name__ == "__main__":
    main()
