"""Generate the favicon, app icons and the link-preview image into public/.
Needs: pip install cairosvg, and the Lilita One + Nunito fonts installed (fc-list).
Usage: python3 scripts/make-icons.py"""
import cairosvg, os

GREEN, DEEP, CREAM, RED, LEAF, STEM, GOLD, WOOD, WOOD_D, FLOOR = (
    "#1d4d32", "#123521", "#fff6e5", "#e0412f", "#5aa83f", "#6b4423", "#f2b33d", "#c58a4f", "#8f5a2c", "#f6e7c8")

APPLE = (  # 100x100 apple, same drawing as the game's SVG symbol
    f'<path d="M50 30c-6-8-20-10-29-2C9 38 12 62 24 78c8 11 17 15 26 10 9 5 18 1 26-10 12-16 15-40 3-50-9-8-23-6-29 2z" fill="{RED}"/>'
    f'<path d="M50 31c0-9 3-16 9-21" stroke="{STEM}" stroke-width="5" stroke-linecap="round" fill="none"/>'
    f'<path d="M56 20c8-9 21-9 27-4-6 9-18 11-27 4z" fill="{LEAF}"/>'
    '<ellipse cx="33" cy="44" rx="7" ry="11" transform="rotate(25 33 44)" fill="#fff" opacity=".35"/>')

def apple(x, y, size, label=None, fs=None):
    s = size / 100
    out = f'<g transform="translate({x} {y}) scale({s})">{APPLE}</g>'
    if label is not None:
        out += (f'<text x="{x + size * 0.5}" y="{y + size * 0.74}" text-anchor="middle" '
                f'font-family="Lilita One" font-size="{fs or size * 0.42}" fill="#fffaf0">{label}</text>')
    return out

def write(name, svg, w, h):
    path = os.path.join("public", name)
    if name.endswith(".svg"):
        open(path, "w").write(svg)
    else:
        cairosvg.svg2png(bytestring=svg.encode(), write_to=path, output_width=w, output_height=h)
    print("wrote", path)

# Favicon: the apple on its own (crisp at 16-32px).
write("favicon.svg", f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">{APPLE}</svg>', 0, 0)

# App icon (also "maskable": the apple sits inside the central safe zone on a full-bleed green field).
def icon_svg(apple_frac):
    a = 512 * apple_frac
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">'
            f'<defs><radialGradient id="g" cx="50%" cy="30%" r="75%"><stop offset="0" stop-color="#2c6a45"/>'
            f'<stop offset="1" stop-color="{DEEP}"/></radialGradient></defs>'
            f'<rect width="512" height="512" fill="url(#g)"/>'
            f'{apple((512 - a) / 2, (512 - a) / 2 + a * 0.03, a, "10", a * 0.34)}</svg>')
for size in (192, 512):
    write(f"icon-{size}.png", icon_svg(0.62), size, size)
write("apple-touch-icon.png", icon_svg(0.7), 180, 180)

# Link preview, 1200x630: title and pitch on the left, the rule itself (3 + 7 boxed = 10) in a crate on the right.
cx, cy, cw, chh = 700, 135, 420, 360
crate = (f'<rect x="{cx}" y="{cy}" width="{cw}" height="{chh}" rx="30" fill="{WOOD}" stroke="{WOOD_D}" stroke-width="4"/>'
         f'<rect x="{cx + 22}" y="{cy + 22}" width="{cw - 44}" height="{chh - 44}" rx="16" fill="{FLOOR}"/>')
grid = [[3, 7, 5], [6, 4, 8], [2, 9, 1]]
cell = 112
gx, gy = cx + 42, cy + 28
apples = "".join(apple(gx + c * cell, gy + r * cell, cell * 0.95, v) for r, row in enumerate(grid) for c, v in enumerate(row))
box = (f'<rect x="{gx - 8}" y="{gy - 2}" width="{cell * 2 + 8}" height="{cell + 4}" rx="18" fill="{GOLD}" fill-opacity=".18" '
       f'stroke="{GOLD}" stroke-width="6" stroke-dasharray="18 12"/>'
       f'<rect x="{gx + cell - 46}" y="{gy - 34}" width="92" height="48" rx="24" fill="{GOLD}"/>'
       f'<text x="{gx + cell}" y="{gy + 2}" text-anchor="middle" font-family="Lilita One" font-size="38" fill="#2a2118">10</text>')
og = (f'<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">'
      f'<defs><radialGradient id="g" cx="35%" cy="20%" r="90%"><stop offset="0" stop-color="#2c6a45"/>'
      f'<stop offset=".55" stop-color="{GREEN}"/><stop offset="1" stop-color="{DEEP}"/></radialGradient></defs>'
      f'<rect width="1200" height="630" fill="url(#g)"/>'
      f'<text x="80" y="268" font-family="Lilita One" font-size="132" fill="#9a2a1e">Fruitbox</text>'
      f'<text x="80" y="260" font-family="Lilita One" font-size="132" fill="{CREAM}">Fruitbox</text>'
      f'<text x="84" y="338" font-family="Nunito" font-weight="800" font-size="40" fill="{CREAM}">Box apples that add up to 10.</text>'
      f'<text x="84" y="392" font-family="Nunito" font-weight="800" font-size="30" fill="#b9d2bd">A new board every day · race friends 1v1</text>'
      f'<rect x="80" y="450" width="300" height="76" rx="22" fill="{RED}"/>'
      f'<text x="230" y="502" text-anchor="middle" font-family="Lilita One" font-size="38" fill="#fffaf0">Play free</text>'
      f'<text x="404" y="501" font-family="Nunito" font-weight="800" font-size="30" fill="{GOLD}">fruitbox.dev</text>'
      f'{crate}{apples}{box}</svg>')
write("og.png", og, 1200, 630)
