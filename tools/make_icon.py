"""Draws static/hamstation-map.ico: a globe with grid lines and squares in the map's three colors."""
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "static" / "hamstation-map.ico"
S = 256


def draw() -> Image.Image:
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((8, 8, S - 8, S - 8), radius=44, fill=(13, 17, 23, 255), outline=(48, 54, 61, 255), width=6)
    c, r = S // 2, 92
    d.ellipse((c - r, c - r, c + r, c + r), fill=(22, 36, 58, 255))
    # grid squares in the three status colors
    cells = [((-1, -1), (34, 197, 94)), ((0, -1), (34, 197, 94)), ((-1, 0), (245, 158, 11)),
             ((0, 0), (34, 197, 94)), ((1, 0), (239, 68, 68)), ((-2, 0), (34, 197, 94)),
             ((0, 1), (245, 158, 11)), ((-1, 1), (239, 68, 68)), ((1, -1), (245, 158, 11))]
    q = 40
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).ellipse((c - r, c - r, c + r, c + r), fill=255)
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer)
    for (gx, gy), col in cells:
        x, y = c + gx * q - 4, c + gy * q - 16
        ld.rectangle((x, y, x + q, y + q), fill=col + (235,))
    im.paste(layer, (0, 0), Image.composite(layer, Image.new("RGBA", (S, S)), mask).split()[3])
    # meridians and parallels
    line = (201, 209, 217, 255)
    d.ellipse((c - r, c - r, c + r, c + r), outline=line, width=7)
    for w in (r // 2, r * 7 // 8):
        d.ellipse((c - w, c - r, c + w, c + r), outline=line, width=4)
    d.line((c, c - r, c, c + r), fill=line, width=4)
    for y in (-r // 2, 0, r // 2):
        half = int((r * r - y * y) ** 0.5)
        d.line((c - half, c + y, c + half, c + y), fill=line, width=4)
    return im


if __name__ == "__main__":
    draw().save(OUT, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    print(OUT)
