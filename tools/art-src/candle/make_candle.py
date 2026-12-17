"""The candle clock: a candle that burns down as a session goes, drawn freehand.

    python3 tools/art-src/candle/make_candle.py

Writes assets/art/candle.svg. Medieval candle clocks were marked with bands so
you could read the time by how far they had burned; here each band is five
minutes, so a longer session is a taller candle and a break is a stub.

Drawn in code to match the traced woodcut buddies: broad-nib ink lines (thick
and thin with the stroke's direction) bent a little as if drawn without a
ruler, and flat hand-coloured washes set slightly off the lines.

Local coordinates: y = 0 is where the candle stands, up is negative. Pieces:
  .stand-floor  a tall brass pricket stand, 455 units down to the floor
  .stand-desk   a small dish with a ring handle, for standing on a desk
  .wax          the candle at its longest (12 bands), clipped to its height
  .top          the burning end: pool, drip, wick, flame, smoke (moves down)
"""
import math
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / 'assets/art/candle.svg'

INK = '#211D18'
WAX, WAX_SHADE, POOL = '#EBD9A8', '#D8C08A', '#F4E6BE'
BAND = '#C4573E'
BRASS, BRASS_SHADE = '#C38742', '#9A6534'
FLAME, FLAME_CORE = '#EFC45A', '#E08A3C'
SMOKE = '#8F8478'

BAND_H = 28          # one band (five minutes) in drawing units
BANDS = 12           # the longest candle: an hour of five-minute bands
MAXL = BAND_H * BANDS
RAD = 23             # the candle's radius
STAND_H = 455        # top of the floor stand's pan to the floor

R = random.Random(11)


# ── drawing helpers ──────────────────────────────────────────────────────────

def bend(pts, amp=1.6, step=5):
    """Fill in a polyline and bend it gently, the way a hand draws a line."""
    segs = list(zip(pts, pts[1:]))
    total = sum(math.dist(a, b) for a, b in segs) or 1
    p1, p2 = R.uniform(0, 6.3), R.uniform(0, 6.3)
    f1, f2 = R.uniform(0.6, 1.2), R.uniform(2.0, 3.2)
    out, run = [], 0.0
    for a, b in segs:
        d = math.dist(a, b)
        if d == 0:
            continue
        n = max(1, int(d / step))
        nx, ny = -(b[1] - a[1]) / d, (b[0] - a[0]) / d
        for i in range(n + (1 if (a, b) == segs[-1] else 0)):
            t = i / n
            u = (run + t * d) / total
            off = amp * (0.7 * math.sin(u * 6.283 * f1 + p1) + 0.3 * math.sin(u * 6.283 * f2 + p2))
            out.append((a[0] + (b[0] - a[0]) * t + nx * off, a[1] + (b[1] - a[1]) * t + ny * off))
        run += d
    return out


def smooth(pts, closed=True):
    """A smooth path through the points (Catmull-Rom as cubic Béziers)."""
    n = len(pts)
    d = f'M{pts[0][0]:.1f} {pts[0][1]:.1f}'
    for i in range(n if closed else n - 1):
        p0 = pts[(i - 1) % n] if closed else pts[max(i - 1, 0)]
        p1, p2 = pts[i], pts[(i + 1) % n]
        p3 = pts[(i + 2) % n] if closed else pts[min(i + 2, n - 1)]
        c1 = (p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6)
        c2 = (p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6)
        d += f'C{c1[0]:.1f} {c1[1]:.1f} {c2[0]:.1f} {c2[1]:.1f} {p2[0]:.1f} {p2[1]:.1f}'
    return d + ('Z' if closed else '')


NIB = math.radians(40)   # the pen's nib angle: strokes along it are thin


def ink(pts, w=6.0, taper=0.22, closed=False, amp=1.6):
    """A broad-nib ink stroke along the points, as a filled shape."""
    pts = bend(pts + ([pts[0]] if closed else []), amp)
    n = len(pts)
    left, right = [], []
    rough = 0.0
    for i, p in enumerate(pts):
        a, b = pts[max(i - 1, 0)], pts[min(i + 1, n - 1)]
        ang = math.atan2(b[1] - a[1], b[0] - a[0])
        rough = 0.6 * rough + 0.4 * R.uniform(-1, 1)       # the ink spreads unevenly
        width = w * (0.42 + 0.58 * abs(math.sin(ang - NIB))) * (1 + 0.22 * rough)
        if not closed and taper:
            e = min(i / (n - 1), 1 - i / (n - 1)) / taper
            width *= 0.3 + 0.7 * min(1.0, e)
        nx, ny = -math.sin(ang), math.cos(ang)
        left.append((p[0] + nx * width / 2, p[1] + ny * width / 2))
        right.append((p[0] - nx * width / 2, p[1] - ny * width / 2))
    if closed:
        return f'<path fill-rule="evenodd" d="{smooth(left)} {smooth(right)}"/>'
    return f'<path d="{smooth(left + right[::-1])}"/>'


def wash(pts, fill, dx=3.0, dy=-2.0, amp=1.4, opacity=None):
    """A flat hand-coloured wash, laid a little off the lines."""
    pts = bend(pts + [pts[0]], amp, step=8)[:-1]
    op = f' opacity="{opacity}"' if opacity else ''
    return f'<path fill="{fill}"{op} d="{smooth([(x + dx, y + dy) for x, y in pts])}"/>'


def arc(cx, cy, rx, ry, a0, a1, n=24):
    """Points along an ellipse from angle a0 to a1 (degrees, 0 = right, 90 = front)."""
    return [(cx + rx * math.cos(math.radians(a0 + (a1 - a0) * i / n)),
             cy + ry * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def group(cls, paint, lines, extra=''):
    return (f'<g class="{cls}"{extra}><g class="paint">{"".join(paint)}</g>'
            f'<g class="ink" fill="{INK}">{"".join(lines)}</g></g>')


# ── the candle at its longest ────────────────────────────────────────────────

def wax():
    top = -MAXL - 12
    paint = [
        wash([(-RAD, 4)] + [(-RAD, top)] + [(RAD, top)] + arc(0, 0, RAD, 6, 0, 180), WAX, dx=2, dy=0),
        wash([(9, 3), (9, top), (RAD, top), (RAD, 2)], WAX_SHADE, dx=1, dy=0, amp=1),
    ]
    lines = [
        ink([(-RAD, 3), (-RAD, top)], w=7.5, taper=0, amp=1.2),
        ink([(RAD, 3), (RAD, top)], w=10, taper=0, amp=1.2),
        ink(arc(0, 0, RAD, 6, 0, 180), w=7, taper=0.1),
    ]
    # the bands: painted rings, each with a scored line, curving round the candle
    for k in range(1, BANDS + 1):
        y = -k * BAND_H
        paint.append(wash(arc(0, y - 3, RAD - 1, 5, 180, 0, 16) + arc(0, y + 3, RAD - 1, 5, 0, 180, 16),
                          BAND, dx=R.uniform(-1, 2), dy=0, amp=0.8))
        lines.append(ink(arc(0, y + 3, RAD - 2, 5, 175, 5, 16), w=3, taper=0.3, amp=0.5))
    # a few hatch strokes down the shadow side
    y = -6
    while y > top + 20:
        h = R.uniform(9, 20)
        x = R.uniform(12, 18)
        if R.random() < 0.7:
            lines.append(ink([(x, y), (x + R.uniform(-1, 1), y - h)], w=3.2, taper=0.45, amp=0.6))
        y -= h + R.uniform(5, 16)
    return group('wax', paint, lines)


# ── the burning end (moved down by the code as the candle burns) ─────────────

def top():
    pool = arc(0, 0, RAD, 7, 0, 360, 36)[:-1]
    drip = [(-16, 4), (-17, 14), (-15.5, 25), (-11.5, 30), (-7.5, 25), (-7, 14), (-6.5, 5)]
    paint = [
        wash(arc(0, 0, RAD + 1, 7, 0, 180, 18) + [(-RAD - 1, 0)], WAX, dx=0, dy=0, amp=0.5),
        wash(pool, POOL, dx=0, dy=0, amp=0.6),
        wash(drip, WAX, dx=1, dy=0, amp=0.4),
    ]
    lines = [
        ink(pool, w=5.5, closed=True, amp=0.6),
        ink([(-16, 6), (-17, 16), (-15.5, 26), (-11.5, 30), (-7.5, 26), (-7, 15), (-6.5, 7)], w=4.6, taper=0.15, amp=0.3),
    ]
    wick = group('wick', [], [ink([(0, 1), (1, -6), (3.5, -13)], w=5, taper=0.2, amp=0.3)])
    teardrop = [(0, -5), (7, -9), (11, -18), (10, -30), (6, -42), (3, -55), (2, -64),
                (0, -55), (-5, -43), (-10, -30), (-11, -18), (-7, -9)]
    core = [(1, -7), (5, -11), (6, -19), (4, -28), (2, -34), (-1, -28), (-4, -19), (-3, -11)]
    flame = group('flame', [wash(teardrop, FLAME, dx=0, dy=0, amp=0.6), wash(core, FLAME_CORE, dx=0, dy=0, amp=0.4)],
                  [ink(teardrop, w=4.4, closed=True, amp=0.5)])
    curl = [(3, -16), (0, -28), (5, -40), (1, -54), (-5, -64), (-2, -78), (3, -88)]
    smoke = (f'<g class="smoke" fill="{SMOKE}">'
             f'{ink(curl, w=4.5, taper=0.35, amp=1)}{ink([(x + 7, y - 6) for x, y in curl[2:]], w=3, taper=0.4, amp=1)}</g>')
    return f'<g class="top">{group("pool", paint, lines)}{wick}{flame}{smoke}</g>'


# ── what it stands in ────────────────────────────────────────────────────────

def stand_floor():
    paint, lines = [], []
    # the pan the candle stands in
    paint.append(wash(arc(0, 0, 40, 10, 180, 360, 18) + [(30, 15), (10, 22), (-10, 22), (-30, 15)], BRASS, dx=2, dy=0))
    lines += [
        ink(arc(0, 0, 40, 10, 180, 360, 22), w=6, taper=0.1),
        ink(arc(0, 1, 40, 10, 0, 180, 22), w=7, taper=0.1),
        ink([(-40, 2), (-30, 15), (-10, 22), (10, 22), (30, 15), (40, 2)], w=8, taper=0.15),
    ]
    # the shaft, with two turned knobs
    sx = 10
    paint.append(wash([(-sx, 20), (-sx, STAND_H - 64), (sx, STAND_H - 64), (sx, 20)], BRASS, dx=1, dy=0, amp=0.8))
    paint.append(wash([(3, 22), (3, STAND_H - 64), (sx, STAND_H - 64), (sx, 22)], BRASS_SHADE, dx=1, dy=0, amp=0.6))
    lines += [ink([(-sx, 22), (-sx, STAND_H - 62)], w=7, taper=0, amp=1.8),
              ink([(sx, 22), (sx, STAND_H - 62)], w=9, taper=0, amp=1.8)]
    for ky, kr in ((120, 21), (275, 19)):
        knob = arc(0, ky, kr, 12, 0, 360, 24)[:-1]
        paint.append(wash(knob, BRASS, dx=1, dy=0, amp=0.6))
        paint.append(wash(arc(0, ky, kr, 12, -60, 60, 10) + [(7, ky + 7), (7, ky - 7)], BRASS_SHADE, dx=0, dy=0, amp=0.4))
        lines.append(ink(knob, w=6.5, closed=True, amp=0.8))
    # the drum at the foot, then three feet with curled toes
    fy = STAND_H - 64
    drum = [(-19, fy - 6), (19, fy - 6), (23, fy + 16), (-23, fy + 16)]
    paint.append(wash(drum, BRASS, dx=1, dy=0, amp=0.5))
    lines.append(ink(drum, w=6.5, closed=True, amp=0.6))
    for foot in ([(-12, fy + 12), (-30, fy + 34), (-44, fy + 58), (-54, STAND_H - 2), (-62, STAND_H - 6)],
                 [(12, fy + 12), (30, fy + 34), (44, fy + 58), (54, STAND_H - 2), (62, STAND_H - 6)],
                 [(0, fy + 14), (2, fy + 36), (4, STAND_H + 2), (11, STAND_H)]):
        lines.append(ink(foot, w=15, taper=0.3, amp=1.2))
    return group('stand-floor', paint, lines)


def stand_desk():
    paint = [
        wash(arc(0, 0, 36, 9, 180, 360, 18) + [(36, 2), (31, 14), (-31, 14), (-36, 2)], BRASS, dx=2, dy=0),
    ]
    lines = [
        ink(arc(0, 0, 36, 9, 180, 360, 22), w=6, taper=0.1),
        ink(arc(0, 1, 36, 9, 0, 180, 22), w=6.5, taper=0.1),
        ink([(-36, 2), (-33, 12), (-20, 16), (20, 16), (33, 12), (36, 2)], w=8, taper=0.15),
        ink(arc(47, 6, 11, 9, 200, 520, 22), w=6.5, taper=0.2, amp=0.6),   # the ring handle
    ]
    return group('stand-desk', paint, lines)


svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-90 {-MAXL - 110} 180 {MAXL + STAND_H + 130}">\n'
       f'<!-- made by tools/art-src/candle/make_candle.py; band = {BAND_H} units = 5 minutes, {BANDS} bands -->\n'
       f'{stand_floor()}\n{stand_desk()}\n{wax()}\n{top()}\n</svg>\n')
OUT.write_text(svg)
print(f'wrote {OUT.relative_to(ROOT)} ({len(svg) // 1024} KB)')
