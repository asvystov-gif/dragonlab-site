"""Cover faces (e.g. of military personnel) with a sunglasses-smiley emoji.

Usage:
  python scripts/cover_faces.py media/originals/photo.jpg --box 410,120,90,110 --box 820,140,85,100
  python scripts/cover_faces.py media/originals/photo.jpg --blur 60,450,90,40   # blur a name tape
  python scripts/cover_faces.py media/originals/photo.jpg --grid      # writes a preview with a 100px grid to find coordinates

Each --box is x,y,w,h in pixels of the ORIGINAL image (the face area). The emoji is drawn
slightly larger than the box so the whole face is hidden. Output: <name>-covered.jpg next to
the input (use it as the image for the site). The original file is not modified.
"""
import argparse
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageOps

SCALE = 1.35  # emoji diameter relative to the larger side of the face box


def smiley(d: int) -> Image.Image:
    """Draw a sunglasses smiley of diameter d (no external assets needed)."""
    s = 4  # supersample for smooth edges
    D = d * s
    im = Image.new("RGBA", (D, D), (0, 0, 0, 0))
    g = ImageDraw.Draw(im)
    g.ellipse((0, 0, D - 1, D - 1), fill=(255, 204, 51, 255), outline=(230, 150, 20, 255), width=max(2, D // 40))
    # sunglasses
    lens_w, lens_h, y0 = D * 0.30, D * 0.17, D * 0.30
    for x0 in (D * 0.14, D * 0.56):
        g.rounded_rectangle((x0, y0, x0 + lens_w, y0 + lens_h), radius=D * 0.06, fill=(25, 25, 25, 255))
    g.rectangle((D * 0.44, y0 + lens_h * 0.2, D * 0.56, y0 + lens_h * 0.4), fill=(25, 25, 25, 255))
    # smile
    g.arc((D * 0.25, D * 0.42, D * 0.75, D * 0.80), start=20, end=160, fill=(120, 60, 10, 255), width=max(3, D // 22))
    return im.resize((d, d), Image.LANCZOS)


def cover(src: Path, boxes: list[tuple[int, int, int, int]], blurs: list[tuple[int, int, int, int]] = ()) -> Path:
    im = ImageOps.exif_transpose(Image.open(src)).convert("RGB")
    for x, y, w, h in blurs:  # e.g. name tapes / call signs
        region = im.crop((x, y, x + w, y + h)).filter(ImageFilter.GaussianBlur(max(6, min(w, h) // 3)))
        im.paste(region, (x, y))
    for x, y, w, h in boxes:
        d = int(max(w, h) * SCALE)
        cx, cy = x + w // 2, y + h // 2
        e = smiley(d)
        im.paste(e, (cx - d // 2, cy - d // 2), e)
    out = src.with_name(f"{src.stem}-covered.jpg")
    im.save(out, quality=92)  # saved without EXIF
    return out


def grid(src: Path) -> Path:
    im = ImageOps.exif_transpose(Image.open(src)).convert("RGB")
    g = ImageDraw.Draw(im)
    for x in range(0, im.width, 100):
        g.line((x, 0, x, im.height), fill=(255, 0, 0), width=1)
        g.text((x + 2, 2), str(x), fill=(255, 0, 0))
    for y in range(0, im.height, 100):
        g.line((0, y, im.width, y), fill=(255, 0, 0), width=1)
        g.text((2, y + 2), str(y), fill=(255, 0, 0))
    out = src.with_name(f"{src.stem}-grid.jpg")
    im.save(out, quality=85)
    return out


def parse_box(s: str) -> tuple[int, int, int, int]:
    x, y, w, h = (int(v) for v in s.split(","))
    return x, y, w, h


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("image", type=Path)
    p.add_argument("--box", type=parse_box, action="append", default=[], help="x,y,w,h of a face")
    p.add_argument("--blur", type=parse_box, action="append", default=[], help="x,y,w,h area to blur (name tapes)")
    p.add_argument("--grid", action="store_true", help="write a coordinate-grid preview instead")
    a = p.parse_args()
    if a.grid:
        print(grid(a.image))
    elif a.box or a.blur:
        print(cover(a.image, a.box, a.blur))
    else:
        p.error("give --box at least once, or --grid")


if __name__ == "__main__":
    main()
