"""Draws StockPulse's iPhone launch images (public/splash) from the app icon in components/AppIcon.tsx.

Run from the repo root:  python3 scripts/generate-splash-images.py   (needs Pillow)

Each image is the icon tile alone, centred on the page colour, at the same size and spot as the first frame of the
animated intro (components/SplashScreen.tsx), so the hand-off from iOS to the app is seamless.
Keep SPLASH_DEVICES in sync with lib/splashDevices.ts, and the sizes and colours in sync with .sp-splash-tile in
app/globals.css.
"""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "splash"

PAGE = (10, 14, 22)  # #0a0e16, the app's page colour
TILE_TOP = (29, 120, 219)  # #1d78db  (tile gradient, 135deg)
TILE_MID = (11, 92, 173)  # #0b5cad  brand blue, as in the app icon
TILE_END = (8, 70, 138)  # #08468a
LINE = (255, 255, 255)
ARROW = (232, 137, 12)  # #e8890c
TILE_CSS_PX = 88
RADIUS_CSS_PX = 22
SS = 4  # supersampling for smooth edges

# (CSS width, CSS height, pixel ratio) for every iPhone shape since the SE.
SPLASH_DEVICES = [
    (440, 956, 3),
    (420, 912, 3),
    (402, 874, 3),
    (430, 932, 3),
    (393, 852, 3),
    (428, 926, 3),
    (390, 844, 3),
    (375, 812, 3),
    (414, 896, 3),
    (414, 896, 2),
    (414, 736, 3),
    (375, 667, 2),
    (320, 568, 2),
]


def lerp(a, b, t):
    return tuple(round(x + (y - x) * t) for x, y in zip(a, b))


def tile_image(px: int) -> Image.Image:
    """The icon tile, px wide, drawn at SS x and left big (the caller shrinks the whole frame)."""
    size = px * SS
    # Diagonal gradient: 0 at top-left, 1 at bottom-right, with the brand blue at 55%.
    ramp = []
    for i in range(256):
        t = i / 255
        ramp.append(lerp(TILE_TOP, TILE_MID, t / 0.55) if t < 0.55 else lerp(TILE_MID, TILE_END, (t - 0.55) / 0.45))
    grad = Image.new("RGB", (size, size))
    pixels = grad.load()
    for y in range(size):
        for x in range(size):
            pixels[x, y] = ramp[(x + y) * 255 // (2 * size - 2)]

    draw = ImageDraw.Draw(grad)
    unit = size / 100  # the icon's viewBox is 0 0 100 100
    pts = [(16, 68), (36, 48), (52, 60), (82, 28)]
    pts = [(x * unit, y * unit) for x, y in pts]
    width = 9 * unit
    draw.line(pts, fill=LINE, width=round(width), joint="curve")
    r = width / 2
    for x, y in (pts[0], pts[-1]):  # round caps
        draw.ellipse([x - r, y - r, x + r, y + r], fill=LINE)
    draw.polygon([(86 * unit, 22 * unit), (86 * unit, 44 * unit), (66 * unit, 26 * unit)], fill=ARROW)

    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=RADIUS_CSS_PX * size / TILE_CSS_PX, fill=255)
    grad.putalpha(mask)
    return grad


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    tiles = {}
    for w, h, dpr in SPLASH_DEVICES:
        if dpr not in tiles:
            tiles[dpr] = tile_image(TILE_CSS_PX * dpr)
        tile = tiles[dpr]
        big = Image.new("RGB", (w * dpr * SS, h * dpr * SS), PAGE)
        x = (big.width - tile.width) // 2
        y = (big.height - tile.height) // 2
        big.paste(tile, (x, y), tile)
        big.resize((w * dpr, h * dpr), Image.LANCZOS).save(OUT / f"launch-{w * dpr}x{h * dpr}.png", optimize=True)


if __name__ == "__main__":
    main()
