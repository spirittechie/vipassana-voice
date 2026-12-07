#!/usr/bin/env python3
"""Generate Chrome icon PNGs for the Vipassana Voice brand."""

from pathlib import Path

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"
CANVAS_SIZE = 512


def scaled_points(points: list[tuple[int, int]]) -> list[tuple[int, int]]:
    return [(x * 4, y * 4) for x, y in points]


def create_icon() -> Image.Image:
    image = Image.new("RGBA", (CANVAS_SIZE, CANVAS_SIZE), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)

    draw.rounded_rectangle((0, 0, 511, 511), radius=104, fill="#312e81")
    draw.polygon(scaled_points([(64, 75), (53, 65), (49, 51), (54, 39), (64, 27), (74, 39), (79, 51), (75, 65)]), fill="#fbbf24")
    draw.polygon(scaled_points([(59, 79), (46, 78), (36, 69), (31, 58), (29, 48), (40, 50), (52, 57), (60, 69), (64, 77)]), fill="#fb7185")
    draw.polygon(scaled_points([(69, 79), (82, 78), (92, 69), (97, 58), (99, 48), (88, 50), (76, 57), (68, 69), (64, 77)]), fill="#fb7185")
    draw.polygon(scaled_points([(64, 79), (52, 72), (39, 69), (26, 71), (35, 82), (49, 86), (64, 82), (79, 86), (93, 82), (102, 71), (89, 69), (76, 72)]), fill="#f97316")

    waveform = [(38, 93, 38, 101), (51, 89, 51, 105), (64, 85, 64, 109), (77, 89, 77, 105), (90, 93, 90, 101)]
    for x1, y1, x2, y2 in waveform:
        draw.line((x1 * 4, y1 * 4, x2 * 4, y2 * 4), fill="#fff7ed", width=20)
        radius = 10
        for x, y in ((x1 * 4, y1 * 4), (x2 * 4, y2 * 4)):
            draw.ellipse((x - radius, y - radius, x + radius, y + radius), fill="#fff7ed")

    return image


def main() -> None:
    source = create_icon()
    for size in (16, 32, 64, 128):
        output = source.resize((size, size), Image.Resampling.LANCZOS)
        output.save(PUBLIC / f"icon{size}.png", optimize=True)


if __name__ == "__main__":
    main()
