"""Draws the extension icons (lime rounded square, near-black play arrow) with no dependencies.

Run: python3 scripts/make_icons.py
"""

import struct
import zlib
from pathlib import Path

LIME = (0xF4, 0xFF, 0x48)
INK = (0x14, 0x14, 0x14)
SAMPLES = 4  # Supersampling per axis, for smooth edges.


def inside_rounded_square(x, y, radius):
    cx = min(max(x, radius), 1 - radius)
    cy = min(max(y, radius), 1 - radius)
    return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2


def inside_triangle(x, y):
    # Play arrow pointing right, slightly right of center for optical balance.
    ax, ay, bx, by, cx, cy = 0.37, 0.26, 0.37, 0.74, 0.76, 0.5

    def side(px, py, qx, qy, rx, ry):
        return (px - rx) * (qy - ry) - (qx - rx) * (py - ry)

    d1 = side(x, y, ax, ay, bx, by)
    d2 = side(x, y, bx, by, cx, cy)
    d3 = side(x, y, cx, cy, ax, ay)
    return not ((d1 < 0 or d2 < 0 or d3 < 0) and (d1 > 0 or d2 > 0 or d3 > 0))


def pixel(px, py, size):
    totals = [0.0, 0.0, 0.0, 0.0]
    for sy in range(SAMPLES):
        for sx in range(SAMPLES):
            x = (px + (sx + 0.5) / SAMPLES) / size
            y = (py + (sy + 0.5) / SAMPLES) / size
            if not inside_rounded_square(x, y, 0.22):
                continue
            color = INK if inside_triangle(x, y) else LIME
            for i in range(3):
                totals[i] += color[i]
            totals[3] += 1
    n = SAMPLES * SAMPLES
    if totals[3] == 0:
        return (0, 0, 0, 0)
    return tuple(round(totals[i] / totals[3]) for i in range(3)) + (round(255 * totals[3] / n),)


def png(size):
    rows = b''.join(
        b'\x00' + b''.join(bytes(pixel(x, y, size)) for x in range(size)) for y in range(size)
    )

    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))

    header = struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', header) + chunk(b'IDAT', zlib.compress(rows, 9)) + chunk(b'IEND', b'')


if __name__ == '__main__':
    out = Path(__file__).resolve().parent.parent / 'icons'
    out.mkdir(exist_ok=True)
    for size in (16, 32, 48, 128):
        (out / f'icon-{size}.png').write_bytes(png(size))
        print(f'icons/icon-{size}.png')
