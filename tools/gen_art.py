#!/usr/bin/env python3
"""Hoptics background art: scope, mesh, contours and sweep. Plain SVG (no scripts, nothing external),
Hoptics palette, deterministic (fixed seeds) so a rebuild gives the same pictures. Drawn large so the
same art can later be rendered as device wallpapers. Usage: python tools/gen_art.py site/img/art"""
import math, os, random, sys

out = sys.argv[1]
os.makedirs(out, exist_ok=True)
CY, MINT, VIO, AMB, BG = "#22d3ee", "#34d399", "#a78bfa", "#fbbf24", "#0a0f14"
f = lambda v: f"{v:.1f}".rstrip("0").rstrip(".")

def write(name, w, h, body, label):
    s = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" preserveAspectRatio="xMidYMid slice" '
         f'role="img" aria-label="{label}">{body}</svg>\n')
    open(os.path.join(out, name), "w").write(s)
    print(name, len(s))

def contours(w, h, n, seed, color, op, step=None):
    """Terrain-like strata: wavy lines whose spacing and swing drift across the picture."""
    r = random.Random(seed)
    waves = [(r.uniform(.6, 2.2) * 2 * math.pi / w, r.uniform(0, 6.3), r.uniform(8, 30)) for _ in range(4)]
    paths = []
    for i in range(n):
        base = (i + .5) * h / n
        amp = .6 + .8 * math.sin(i * .35 + seed)
        pts = []
        for x in range(-20, w + 21, step or max(8, w // 90)):
            y = base + amp * sum(a * math.sin(k * x + p + i * .18) for k, p, a in waves)
            pts.append(f"{f(x)} {f(y)}")
        paths.append("M" + " L".join(pts))
    return f'<path d="{" ".join(paths)}" fill="none" stroke="{color}" stroke-opacity="{op}" stroke-width="1"/>'

def mesh(w, h, n, seed, box=None, reach=None, hot=3):
    """Nodes joined to their near neighbours; a few links glow like packets on a path."""
    r = random.Random(seed)
    x0, y0, x1, y1 = box or (0, 0, w, h)
    pts = [(r.uniform(x0, x1), r.uniform(y0, y1)) for _ in range(n)]
    reach = reach or (x1 - x0) / 6
    links = set()
    for i, (ax, ay) in enumerate(pts):
        near = sorted(range(n), key=lambda j: (pts[j][0] - ax) ** 2 + (pts[j][1] - ay) ** 2)[1:4]
        for j in near:
            if math.dist(pts[i], pts[j]) < reach:
                links.add(tuple(sorted((i, j))))
    links = sorted(links)
    d = " ".join(f"M{f(pts[a][0])} {f(pts[a][1])}L{f(pts[b][0])} {f(pts[b][1])}" for a, b in links)
    s = f'<path d="{d}" stroke="{CY}" stroke-opacity=".24" stroke-width="1"/>'
    # glowing paths: walk a few links from random nodes
    for k in range(hot):
        a = r.randrange(n); walk = [a]
        for _ in range(3):
            nxt = [b if a2 == walk[-1] else a2 for a2, b in links if walk[-1] in (a2, b)]
            nxt = [x for x in nxt if x not in walk]
            if not nxt: break
            walk.append(r.choice(nxt))
        if len(walk) > 1:
            col = (CY, MINT, VIO)[k % 3]
            dd = "M" + " L".join(f"{f(pts[i][0])} {f(pts[i][1])}" for i in walk)
            s += f'<path d="{dd}" fill="none" stroke="{col}" stroke-opacity=".55" stroke-width="1.6" stroke-dasharray="2 9" stroke-linecap="round"/>'
    for i, (x, y) in enumerate(pts):
        big = r.random() < .18
        col = MINT if r.random() < .12 else (VIO if r.random() < .1 else CY)
        if big:
            s += f'<circle cx="{f(x)}" cy="{f(y)}" r="9" fill="{col}" fill-opacity=".08"/>'
        s += f'<circle cx="{f(x)}" cy="{f(y)}" r="{2.6 if big else 1.6}" fill="{col}" fill-opacity="{.75 if big else .45}"/>'
    return s

def reticle(cx, cy, R, op=1.0):
    """The Hoptics scope: rings, a dashed inner ring, crosshair gaps and degree ticks."""
    s = f'<g fill="none" stroke="{CY}" stroke-opacity="{.22 * op}">'
    for k, rr in enumerate((R, R * .72, R * .44)):
        dash = ' stroke-dasharray="3 7"' if k == 2 else ""
        s += f'<circle cx="{f(cx)}" cy="{f(cy)}" r="{f(rr)}"{dash}/>'
    t = []
    for deg in range(0, 360, 5):
        a = math.radians(deg); ln = 18 if deg % 30 == 0 else 8
        t.append(f"M{f(cx + R * math.cos(a))} {f(cy + R * math.sin(a))}L{f(cx + (R - ln) * math.cos(a))} {f(cy + (R - ln) * math.sin(a))}")
    s += f'<path d="{" ".join(t)}"/>'
    g = R * .16
    s += (f'<path d="M{f(cx - R * 1.15)} {f(cy)}H{f(cx - g)}M{f(cx + g)} {f(cy)}H{f(cx + R * 1.15)}'
          f'M{f(cx)} {f(cy - R * 1.15)}V{f(cy - g)}M{f(cx)} {f(cy + g)}V{f(cy + R * 1.15)}" stroke-opacity="{.3 * op}"/>')
    s += f'<circle cx="{f(cx)}" cy="{f(cy)}" r="{f(R * .05)}" stroke-opacity="{.5 * op}"/></g>'
    return s

def sweep(cx, cy, R, gid):
    return (f'<defs><radialGradient id="{gid}g" cx="{f(cx)}" cy="{f(cy)}" r="{f(R)}" gradientUnits="userSpaceOnUse">'
            f'<stop offset="0" stop-color="{CY}" stop-opacity=".18"/><stop offset="1" stop-color="{CY}" stop-opacity="0"/></radialGradient></defs>'
            f'<path d="M{f(cx)} {f(cy)}L{f(cx + R)} {f(cy)}A{f(R)} {f(R)} 0 0 0 {f(cx + R * math.cos(math.radians(-42)))} {f(cy + R * math.sin(math.radians(-42)))}Z" fill="url(#{gid}g)"/>'
            f'<path d="M{f(cx)} {f(cy)}L{f(cx + R)} {f(cy)}" stroke="{CY}" stroke-opacity=".45" stroke-width="1.4"/>')

# 1. scope: the hero backdrop (scope at the right, contours and a mesh behind it)
W, H = 1600, 900
body = (contours(W, H, 26, 3, CY, .05) + mesh(W, H, 46, 11, box=(820, 60, 1560, 840), reach=190, hot=3)
        + reticle(1170, 430, 380) + sweep(1170, 430, 380, "sc"))
body += "".join(f'<circle cx="{x}" cy="{y}" r="4" fill="{c}"/><circle cx="{x}" cy="{y}" r="12" fill="none" stroke="{c}" stroke-opacity=".35"/>'
                for x, y, c in ((1388, 268, MINT), (996, 612, VIO), (1290, 640, AMB)))
write("scope.svg", W, H, body, "Hoptics scope: rings and a radar sweep over a mesh of nodes")

# 2. mesh: a wide band of nodes and glowing paths
W, H = 1600, 360
write("mesh.svg", W, H, contours(W, H, 9, 7, VIO, .06) + mesh(W, H, 70, 5, reach=170, hot=5), "Hoptics mesh: nodes and links")

# 3. contours: quiet terrain lines for big sections
W, H = 1600, 1000
write("contours.svg", W, H, contours(W, H, 34, 9, CY, .06) + contours(W, H, 12, 21, VIO, .05), "Hoptics terrain contours")

# 4. sweep: the community band (scope at the right edge, sweep and blips)
W, H = 900, 420
body = reticle(760, 210, 240, .9) + sweep(760, 210, 240, "sw") + mesh(W, H, 18, 2, box=(540, 30, 890, 390), reach=150, hot=2)
write("sweep.svg", W, H, body, "Hoptics radar sweep")
