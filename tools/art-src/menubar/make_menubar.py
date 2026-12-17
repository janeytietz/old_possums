"""The menu bar possum, straight from the woodcut drawing's own ink lines.

    python3 tools/art-src/menubar/make_menubar.py

Takes the head's ink paths from assets/art/possum-writing.svg (no re-tracing),
splits them into their separate strokes, keeps the outline, ears, eyes, nose
and grin, and drops the tiny fur flecks that would turn to mush at 16 pixels.
Writes head.svg (awake) and head-asleep.svg (eyes shut, using the drawing's own
eyelid lines) here, then renders the Mac app's template icons (black on clear,
1x / 2x / 3x) into mac/Resources/.
"""
import re
import subprocess
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
SRC = ROOT / 'assets/art/possum-writing.svg'
OUT = ROOT / 'mac/Resources'

KEEP_AREA = 150          # strokes smaller than this (in the drawing's 1024 space) are fur flecks
LINE = 7                 # extra ink weight so the lines hold up small (drawing units)
VIEW = (326, 70, 280, 334)   # the head, with a little room
ICON_PT = 18             # menu bar height in points

TOKEN = re.compile(r'[MmLlHhVvCcSsQqTtZz]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?')
ARGS = {'M': 2, 'L': 2, 'H': 1, 'V': 1, 'C': 6, 'S': 4, 'Q': 4, 'T': 2, 'Z': 0}


def subpaths(d):
    """Split a path into standalone subpaths, each with its bounding box (from its points)."""
    toks = TOKEN.findall(d)
    out, cur, pts = [], [], []
    x = y = sx = sy = 0.0
    cmd = None
    i = 0
    while i < len(toks):
        t = toks[i]
        if t.isalpha():
            cmd = t
            i += 1
            if cmd in 'Zz':
                cur.append('z'); x, y = sx, sy
                continue
        n = ARGS[cmd.upper()]
        vals = [float(v) for v in toks[i:i + n]]
        i += n
        rel = cmd.islower()
        c = cmd.upper()
        if c == 'M':
            if cur:
                out.append((' '.join(cur), pts))
            nx, ny = (x + vals[0], y + vals[1]) if rel else vals
            x, y, sx, sy = nx, ny, nx, ny
            cur, pts = [f'M{x:.2f} {y:.2f}'], [(x, y)]
            cmd = 'l' if rel else 'L'          # further pairs after a moveto are linetos
            continue
        cur.append(cmd + ' '.join(f'{v:.2f}' for v in vals))
        if c == 'H':
            x = x + vals[0] if rel else vals[0]
        elif c == 'V':
            y = y + vals[0] if rel else vals[0]
        else:
            for k in range(0, n, 2):
                px, py = (x + vals[k], y + vals[k + 1]) if rel else (vals[k], vals[k + 1])
                pts.append((px, py))
            x, y = pts[-1]
            continue
        pts.append((x, y))
    if cur:
        out.append((' '.join(cur), pts))
    boxed = []
    for d2, p in out:
        xs = [a for a, _ in p]; ys = [b for _, b in p]
        boxed.append((d2, (min(xs), min(ys), max(xs), max(ys))))
    return boxed


def area(b):
    return (b[2] - b[0]) * (b[3] - b[1])


src = SRC.read_text()
head = src[src.index('<g id="head">'):src.index('<g id="writing-arm">')]
ink = head[head.index('<g class="ink"'):head.index('<g id="lids"')]
shut = re.findall(r'<path class="shut" d="([^"]+)"', head)
eyes = [(377.0, 259.0, 14.0, 21.0), (459.9, 257.0, 25.0, 27.0)]   # the lids' ellipses: where the eyes are

strokes = []
for d in re.findall(r'<path[^>]*\sd="([^"]+)"', ink):
    strokes += subpaths(d)
kept = [(d, b) for d, b in strokes if area(b) >= KEEP_AREA]
def in_eye(b):
    # an eye stroke: centred on one of the eyes, and no bigger than it
    return any(abs((b[0] + b[2]) / 2 - cx) < rx and abs((b[1] + b[3]) / 2 - cy) < ry
               and b[2] - b[0] < 2.4 * rx and b[3] - b[1] < 2.4 * ry for cx, cy, rx, ry in eyes)
print(f'{len(strokes)} strokes, kept {len(kept)}; eye strokes: {sum(in_eye(b) for _, b in kept)}')


# The nose is a little pink ring in the drawing; small, a solid dot reads better.
nose = [b for _, b in kept if b[2] < 380 and b[1] > 360]
nx = sum((b[0] + b[2]) / 2 for b in nose) / len(nose); ny = sum((b[1] + b[3]) / 2 for b in nose) / len(nose)
NOSE = f'<circle cx="{nx:.1f}" cy="{ny:.1f}" r="13" fill="#000"/>'


def svg(paths, extra=''):
    x, y, w, h = VIEW
    # one compound path, so the holes inside strokes (the ear's inner edge) stay open
    body = f'<path d="{" ".join(paths)}"/>'
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x} {y} {w} {h}">'
            f'<g fill="#000" stroke="#000" stroke-width="{LINE}" stroke-linejoin="round" stroke-linecap="round">{body}</g>{NOSE}{extra}</svg>')


awake = svg([d for d, _ in kept])
asleep = svg([d for d, b in kept if not in_eye(b)],
             ''.join(f'<path d="{d}" fill="none" stroke="#000" stroke-width="{LINE + 6}" stroke-linecap="round"/>' for d in shut))
(HERE / 'head.svg').write_text(awake)
(HERE / 'head-asleep.svg').write_text(asleep)

# Template icons for the menu bar: black, with the ink as the alpha.
from PIL import Image
OUT.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory() as tmp:
    tmp = Path(tmp)
    for name in ('head', 'head-asleep'):
        subprocess.run(['qlmanage', '-t', '-s', '1024', '-o', str(tmp), str(HERE / f'{name}.svg')], check=True, capture_output=True)
        big = Image.open(tmp / f'{name}.svg.png').convert('L')
        bbox = Image.eval(big, lambda v: 255 if v < 250 else 0).getbbox()
        big = big.crop(bbox)
        for scale in (1, 2, 3):
            h = ICON_PT * scale
            w = round(big.width * h / big.height)
            small = big.resize((w, h), Image.LANCZOS)
            alpha = Image.eval(small, lambda v: 255 - v)
            icon = Image.new('RGBA', (w, h), (0, 0, 0, 0))
            icon.putalpha(alpha)
            suffix = '' if scale == 1 else f'@{scale}x'
            icon.save(OUT / f'menubar-{name}{suffix}.png')
        print('wrote', name, f'{w // 3}x{ICON_PT}pt')
