from __future__ import annotations

import argparse
import json
from pathlib import Path

import pypdfium2 as pdfium


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Render each page of a PDF into local slide images plus a slides.json manifest."
    )
    parser.add_argument("pdf_path", help="Path to the source PDF")
    parser.add_argument(
        "--outdir",
        default="assets/rendered-proposal-final",
        help="Folder that will receive slide images and slides.json",
    )
    parser.add_argument(
        "--scale",
        type=float,
        default=1.5,
        help="Render scale multiplier. 1.0 matches the source page size.",
    )
    parser.add_argument(
        "--quality",
        type=int,
        default=88,
        help="WebP quality from 0-100",
    )
    return parser


def main() -> int:
    args = build_parser().parse_args()
    pdf_path = Path(args.pdf_path).resolve()
    outdir = Path(args.outdir).resolve()
    outdir.mkdir(parents=True, exist_ok=True)

    document = pdfium.PdfDocument(str(pdf_path))
    slides = []

    for index in range(len(document)):
        page = document[index]
        bitmap = page.render(scale=args.scale)
        image = bitmap.to_pil()

        filename = f"slide-{index + 1:03d}.webp"
        output_path = outdir / filename
        image.save(output_path, "WEBP", quality=args.quality, method=6)

        slides.append(
            {
                "src": f"{outdir.parent.name}/{outdir.name}/{filename}",
                "width": image.width,
                "height": image.height,
            }
        )

        bitmap.close()
        page.close()

    manifest = {
        "title": pdf_path.stem.replace("-", " "),
        "totalSlides": len(slides),
        "slides": slides,
    }
    manifest_path = outdir / "slides.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    print(f"Rendered {len(slides)} slides to {outdir}")
    print(f"Wrote manifest {manifest_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
