from __future__ import annotations

from pathlib import Path

from PIL import Image


SOURCE = Path("logo-02.png")
TARGET = Path("assets/brand/logo-white-cropped.png")
PADDING = 20


def main() -> int:
    image = Image.open(SOURCE).convert("RGBA")
    alpha = image.getchannel("A")
    bounds = alpha.getbbox()

    if bounds is None:
        raise SystemExit("No visible pixels found in source logo.")

    left, top, right, bottom = bounds
    left = max(0, left - PADDING)
    top = max(0, top - PADDING)
    right = min(image.width, right + PADDING)
    bottom = min(image.height, bottom + PADDING)

    cropped = image.crop((left, top, right, bottom))
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    cropped.save(TARGET)

    print(f"Saved cropped logo to {TARGET} with size {cropped.size}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
