#!/usr/bin/env python3
"""Generate the dApp Store listing assets in publishing/media/ from the app icon and emulator screenshots.

Usage (needs Pillow, macOS system fonts):
    python3 publishing/tools/make_assets.py <dir-with-1080x2400-screenshots>

Outputs (all opaque RGB PNGs):
    media/icon-512.png               512x512   app icon (no transparency)
    media/banner-1200x600.png        1200x600  listing banner
    media/feature-1200x1200.png      1200x1200 feature graphic (optional in the portal)
    media/screenshots/0N-*.png       1080x2400 phone screenshots (portrait, all the same size)
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[2]  # app/
OUT = ROOT / 'publishing' / 'media'
ICON = ROOT / 'assets' / 'images' / 'icon.png'

BG = (7, 13, 11)
BG2 = (8, 32, 26)
TEXT = (236, 247, 242)
MUTED = (138, 163, 153)
ACCENT = (16, 185, 129)
ACCENT_SOFT = (52, 211, 153)

# (source file in the screenshot dir, listing name) — order = order in the store listing.
SCREENSHOTS = [
    ('25-v101-release-welcome.png', '01-welcome.png'),
    ('21-readonly-health-clean.png', '02-wallet-health.png'),
    ('22-token-detail-clean.png', '03-token-detail-exit-check.png'),
    ('23-sweep-confirm-clean.png', '04-sweep-confirm.png'),
    ('24-sweep-success-clean.png', '05-sweep-success.png'),
    ('27-v101-release-signed-report.png', '06-signed-health-report.png'),
]


def font(size, bold=False):
    path = '/System/Library/Fonts/Avenir Next.ttc'
    # Avenir Next.ttc: index 0 = Bold, 7 = Regular (macOS); fall back to Helvetica.
    try:
        return ImageFont.truetype(path, size, index=0 if bold else 7)
    except OSError:
        return ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', size, index=1 if bold else 0)


def gradient(w, h):
    img = Image.new('RGB', (w, h), BG)
    px = img.load()
    for y in range(h):
        for x in range(w):
            t = max(0.0, 1.0 - ((x / w - 0.15) ** 2 + (y / h - 0.2) ** 2) ** 0.5 * 1.4)
            px[x, y] = tuple(int(BG[i] + (BG2[i] - BG[i]) * t) for i in range(3))
    return img


def rounded(img, radius):
    mask = Image.new('L', img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, img.size[0] - 1, img.size[1] - 1], radius, fill=255)
    out = Image.new('RGBA', img.size)
    out.paste(img, (0, 0), mask)
    return out


def phone(shot_path, width):
    shot = Image.open(shot_path).convert('RGB')
    h = int(shot.size[1] * width / shot.size[0])
    shot = shot.resize((width, h), Image.LANCZOS)
    bezel = max(6, width // 40)
    frame = Image.new('RGB', (width + 2 * bezel, h + 2 * bezel), (28, 46, 39))
    frame.paste(shot, (bezel, bezel))
    return rounded(frame, bezel * 4)


def paste_with_shadow(canvas, img, xy):
    shadow = Image.new('RGBA', (img.size[0] + 60, img.size[1] + 60), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle([30, 30, img.size[0] + 30, img.size[1] + 30], 40, fill=(0, 0, 0, 160))
    shadow = shadow.filter(ImageFilter.GaussianBlur(18))
    canvas.paste(shadow, (xy[0] - 30, xy[1] - 18), shadow)
    canvas.paste(img, xy, img)


def icon(size):
    return Image.open(ICON).convert('RGBA').resize((size, size), Image.LANCZOS)


def main(shots_dir):
    shots_dir = Path(shots_dir)
    (OUT / 'screenshots').mkdir(parents=True, exist_ok=True)

    # Icon: 512x512, opaque.
    ic = Image.new('RGB', (512, 512), BG)
    ic.paste(icon(512), (0, 0), icon(512))
    ic.save(OUT / 'icon-512.png', optimize=True)

    # Screenshots: copied as-is (1080x2400, portrait), opaque PNG.
    for src, dst in SCREENSHOTS:
        im = Image.open(shots_dir / src).convert('RGB')
        assert im.size == (1080, 2400), (src, im.size)
        im.save(OUT / 'screenshots' / dst, optimize=True)

    shot = lambda i: shots_dir / SCREENSHOTS[i][0]

    # Banner 1200x600.
    b = gradient(1200, 600).convert('RGBA')
    d = ImageDraw.Draw(b)
    b.paste(icon(112), (64, 92), icon(112))
    d.text((196, 104), 'TailSweep', font=font(76, True), fill=TEXT)
    d.text((66, 250), 'Sweep your wallet’s long tail.', font=font(40, True), fill=ACCENT_SOFT)
    lines = ['Grade every token with CoinGecko data,', 'check what you could really sell, and burn', 'the junk to reclaim rent SOL in one signature.']
    for i, line in enumerate(lines):
        d.text((66, 318 + i * 40), line, font=font(28), fill=MUTED)
    d.text((66, 520), 'Market data by CoinGecko · Mobile Wallet Adapter', font=font(20), fill=(93, 116, 105))
    paste_with_shadow(b, phone(shot(1), 230), (930, 70))
    paste_with_shadow(b, phone(shot(2), 230), (760, 150))
    b.convert('RGB').save(OUT / 'banner-1200x600.png', optimize=True)

    # Feature graphic 1200x1200.
    f = gradient(1200, 1200).convert('RGBA')
    d = ImageDraw.Draw(f)
    f.paste(icon(132), (534, 70), icon(132))
    title = 'TailSweep'
    tw = d.textlength(title, font=font(96, True))
    d.text(((1200 - tw) / 2, 214), title, font=font(96, True), fill=TEXT)
    tag = 'The long-tail health check for your wallet'
    tw = d.textlength(tag, font=font(40))
    d.text(((1200 - tw) / 2, 344), tag, font=font(40), fill=ACCENT_SOFT)
    for idx, x, y in [(1, 70, 470), (2, 430, 440), (4, 790, 470)]:
        paste_with_shadow(f, phone(shot(idx), 330), (x, y))
    f.convert('RGB').save(OUT / 'feature-1200x1200.png', optimize=True)

    for p in sorted(OUT.rglob('*.png')):
        with Image.open(p) as im:
            print(f'{p.relative_to(ROOT)}  {im.size[0]}x{im.size[1]}  {im.mode}  {p.stat().st_size // 1024} KB')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
