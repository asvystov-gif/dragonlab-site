"""Merge drafted news items into the site's news feed and prepare their images.

Usage: python scripts/build_news.py media/news-draft.json [--originals media/originals]
       [--feed web/src/content/news.json] [--img-dir web/public/img/news] [--max 40]

Draft item: {id, date (YYYY-MM-DD), title, text, image (file in originals or null), source_url, platform}
Images are converted to WebP (960px wide, metadata stripped) and referenced as "img/news/<name>.webp".
Items already in the feed (same id or source_url) are skipped.
"""
import argparse
import json
from pathlib import Path

from PIL import Image, ImageOps

REQUIRED = ("id", "date", "title", "text", "source_url", "platform")


def convert(src: Path, dest_dir: Path, width: int = 960) -> str:
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / f"{src.stem}.webp"
    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
        im.thumbnail((width, width * 4))
        im.save(dest, "WEBP", quality=80, method=6)  # no EXIF/GPS written
    return f"img/news/{dest.name}"


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("draft", type=Path)
    p.add_argument("--originals", type=Path, default=Path("media/originals"))
    p.add_argument("--feed", type=Path, default=Path("web/src/content/news.json"))
    p.add_argument("--img-dir", type=Path, default=Path("web/public/img/news"))
    p.add_argument("--max", type=int, default=40)
    a = p.parse_args()

    feed = json.loads(a.feed.read_text(encoding="utf-8")) if a.feed.exists() else []
    seen = {n["id"] for n in feed} | {n["source_url"] for n in feed}
    draft = json.loads(a.draft.read_text(encoding="utf-8"))

    added = 0
    for item in draft:
        missing = [k for k in REQUIRED if not item.get(k)]
        if missing:
            print(f"skip (missing {missing}): {item.get('id')}")
            continue
        if item["id"] in seen or item["source_url"] in seen:
            continue
        entry = {k: item[k] for k in REQUIRED}
        entry["image"] = None
        if item.get("image"):
            src = a.originals / item["image"]
            if src.exists():
                entry["image"] = convert(src, a.img_dir)
            else:
                print(f"warning: image not found {src}")
        feed.append(entry)
        seen |= {entry["id"], entry["source_url"]}
        added += 1

    feed.sort(key=lambda n: n["date"], reverse=True)
    feed = feed[: a.max]
    a.feed.write_text(json.dumps(feed, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"added {added}, feed now has {len(feed)} items")


if __name__ == "__main__":
    main()
