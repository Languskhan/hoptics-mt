#!/usr/bin/env python3
"""Draws the Elecrow ThinkNode M9 for the website (site/img/radios/m9.svg) as it really looks: a black phone-shaped
case, the 2.4" screen with "M9" above its corner, the blue band of shortcut keys (messages, home, quick message,
the square navigation key, back, location, map) and the four-row keyboard with its second characters. It also writes
where each button is (site/try/m9-keys.js), so the Try page can make the drawing's buttons press the demo's keys.

  tools/make_m9_art.py [screen.png]   (the screen picture shown in the drawing; default: keep the current one)
"""
import base64
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SVG = ROOT / "site" / "img" / "radios" / "m9.svg"
KEYS = ROOT / "site" / "try" / "m9-keys.js"

W, H = 268, 500  # the case
SCR = (32, 72, 204, 153)  # the screen (4:3, like the 320x240 panel)
FONT = "Rubik,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif"

if len(sys.argv) > 1:
    pic = "data:image/png;base64," + base64.b64encode(pathlib.Path(sys.argv[1]).read_bytes()).decode("ascii")
else:
    m = re.search(r'<image href="(data:image/png;base64,[A-Za-z0-9+/=]+)"', SVG.read_text(encoding="utf-8"))
    if not m:
        sys.exit("no screen picture in the current drawing: pass one")
    pic = m.group(1)

o = []
hot = []  # [x, y, w, h, key, label]: key is a character, or a name the Try page maps to the demo's keys
a = o.append


def esc(t):
    return t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


a(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-8 -6 {W + 16} {H + 22}" role="img" '
  'aria-label="Elecrow ThinkNode M9 running Hoptics: a 2.4-inch screen above a blue band of shortcut keys around a square '
  'navigation key, and a four-row QWERTY keyboard">')
a('<defs>'
  '<linearGradient id="body" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#26282c"/><stop offset=".25" stop-color="#111214"/><stop offset="1" stop-color="#060607"/></linearGradient>'
  '<linearGradient id="rim" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#6a7078"/><stop offset=".05" stop-color="#1d1f22"/><stop offset=".95" stop-color="#1d1f22"/><stop offset="1" stop-color="#5a6068"/></linearGradient>'
  '<linearGradient id="glass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".12"/><stop offset=".34" stop-color="#fff" stop-opacity=".02"/><stop offset=".35" stop-color="#fff" stop-opacity="0"/></linearGradient>'
  '<linearGradient id="band" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3aa6e6"/><stop offset=".45" stop-color="#1676b8"/><stop offset="1" stop-color="#0b4a7d"/></linearGradient>'
  '<linearGradient id="bandHi" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".45"/><stop offset=".5" stop-color="#fff" stop-opacity=".06"/><stop offset=".51" stop-color="#fff" stop-opacity="0"/></linearGradient>'
  '<linearGradient id="k" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a3d42"/><stop offset=".4" stop-color="#1a1b1e"/><stop offset="1" stop-color="#08080a"/></linearGradient>'
  '<radialGradient id="nav" cx=".5" cy=".5" r=".6"><stop offset="0" stop-color="#e9f6ff"/><stop offset=".3" stop-color="#8fb9d6"/><stop offset=".7" stop-color="#3d6f93"/><stop offset="1" stop-color="#16405f"/></radialGradient>'
  '<linearGradient id="navRim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#bfe6ff"/><stop offset=".5" stop-color="#2d8fd0"/><stop offset="1" stop-color="#0e4d7e"/></linearGradient>'
  '<radialGradient id="round" cx=".45" cy=".35" r=".7"><stop offset="0" stop-color="#5fb8ec"/><stop offset="1" stop-color="#0d4f86"/></radialGradient>'
  f'<clipPath id="scr"><rect x="{SCR[0]}" y="{SCR[1]}" width="{SCR[2]}" height="{SCR[3]}" rx="1.5"/></clipPath>'
  '</defs>')
# case
a(f'<rect x="2" y="8" width="{W}" height="{H}" rx="34" fill="#000" opacity=".4"/>')
a(f'<rect width="{W}" height="{H}" rx="34" fill="url(#rim)"/>')
a(f'<rect x="3" y="2.5" width="{W - 6}" height="{H - 5}" rx="31" fill="url(#body)"/>')
a(f'<rect x="3" y="2.5" width="{W - 6}" height="{H - 5}" rx="31" fill="none" stroke="#fff" stroke-opacity=".08"/>')
a(f'<rect x="{W}" y="236" width="3" height="34" rx="1.5" fill="#2c2f33"/>')  # the power switch on the right side
# screen, its bezel, and "M9" above its top-right corner
a(f'<text x="{SCR[0] + SCR[2] - 2}" y="{SCR[1] - 8}" text-anchor="end" font-family="{FONT}" font-size="12" font-weight="700" fill="#6c7279">M9</text>')
a(f'<rect x="{SCR[0] - 6}" y="{SCR[1] - 6}" width="{SCR[2] + 12}" height="{SCR[3] + 12}" rx="5" fill="#030304"/>')
a(f'<g clip-path="url(#scr)"><rect x="{SCR[0]}" y="{SCR[1]}" width="{SCR[2]}" height="{SCR[3]}" fill="#0a0f14"/>'
  f'<image href="{pic}" x="{SCR[0]}" y="{SCR[1]}" width="{SCR[2]}" height="{SCR[3]}" preserveAspectRatio="none"/></g>')
a(f'<rect x="3" y="2.5" width="{W - 6}" height="240" rx="31" fill="url(#glass)"/>')

# ---- the blue band of shortcut keys
BY, BH = 244, 78
a(f'<rect x="9" y="{BY}" width="{W - 18}" height="{BH}" rx="9" fill="url(#band)"/>')
a(f'<rect x="9" y="{BY}" width="{W - 18}" height="{BH}" rx="9" fill="url(#bandHi)"/>')
a(f'<rect x="9.5" y="{BY + .5}" width="{W - 19}" height="{BH - 1}" rx="8.5" fill="none" stroke="#9ad6ff" stroke-opacity=".55"/>')
cy = BY + BH / 2
def ic(w=1.6):
    return f'fill="none" stroke="#f4fbff" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"'


ICON = ic()


def round_key(cx, path, key, label):
    a(f'<circle cx="{cx}" cy="{cy}" r="16" fill="url(#round)" stroke="#bfe6ff" stroke-opacity=".7"/>')
    a(f'<g transform="translate({cx} {cy})">{path}</g>')
    hot.append([cx - 18, cy - 18, 36, 36, key, label])


def small(cx, y, path, key, label):
    a(f'<g transform="translate({cx} {y})">{path}</g>')
    hot.append([cx - 13, y - 13, 26, 26, key, label])


# far left: the messages key (two speech bubbles); far right: the map key
round_key(36, f'<path d="M-7 -6h9a2 2 0 0 1 2 2v4a2 2 0 0 1 -2 2h-5l-3 3v-3h-1a2 2 0 0 1 -2 -2v-4a2 2 0 0 1 2 -2z" {ICON}/>'
              f'<path d="M5 -3h1a2 2 0 0 1 2 2v4a2 2 0 0 1 -2 2h-1v3l-3 -3h-3" {ICON}/>', "chats", "Messages")
round_key(W - 36, f'<rect x="-7" y="-7" width="14" height="14" rx="2.5" {ICON}/><path d="M-2 -7v14M3 -7v14" {ic(1.1)}/>'
                  f'<path d="M1 -1a2.2 2.2 0 1 1 4.4 0c0 1.7 -2.2 3.6 -2.2 3.6s-2.2 -1.9 -2.2 -3.6z" fill="#f4fbff"/>', "map", "Map")
# left column: home above, quick message below; right column: back above, location below
small(72, cy - 17, f'<path d="M-6 0l6 -6 6 6M-4 -1.5v6.5h8v-6.5" {ICON}/>', "home", "Home")
small(72, cy + 17, f'<rect x="-6" y="-5" width="12" height="9" rx="1.5" {ICON}/><path d="M-2 4l-1.5 3 4 -3M-3.5 -1.5h7M-3.5 1h4.5" {ic(1.2)}/>',
      "quick", "Quick message")
small(W - 72, cy - 17, f'<path d="M-3 -6l-4 4 4 4M-7 -2h8a5 5 0 0 1 0 10h-2" {ICON}/>', "back", "Back")
small(W - 72, cy + 17, f'<path d="M0 6s-5 -5 -5 -8.5a5 5 0 0 1 10 0c0 3.5 -5 8.5 -5 8.5z" {ICON}/><circle cy="-2.5" r="1.7" fill="#f4fbff"/>'
      f'<path d="M-6 7.5h12" {ic(1.2)}/>', "advert", "Location: send an advert (hold for the whole mesh)")
# the square navigation key in the middle: four directions and its centre (Enter)
NX, NS = W / 2, 60
a(f'<rect x="{NX - NS / 2 - 3}" y="{cy - NS / 2 - 3}" width="{NS + 6}" height="{NS + 6}" rx="15" fill="url(#navRim)"/>')
a(f'<rect x="{NX - NS / 2}" y="{cy - NS / 2}" width="{NS}" height="{NS}" rx="12" fill="url(#nav)"/>')
for r in range(4, 27, 4):  # the brushed, spun-metal rings of the key
    a(f'<circle cx="{NX}" cy="{cy}" r="{r}" fill="none" stroke="#fff" stroke-opacity="{.05 + r / 300:.2f}" stroke-width=".7"/>')
a(f'<rect x="{NX - NS / 2}" y="{cy - NS / 2}" width="{NS}" height="{NS / 2}" rx="12" fill="#fff" opacity=".12"/>')
t = NS / 3
hot += [[NX - t / 2, cy - NS / 2, t, t, "up", "Up"], [NX - t / 2, cy + NS / 2 - t, t, t, "down", "Down"],
        [NX - NS / 2, cy - t / 2, t, t, "left", "Left"], [NX + NS / 2 - t, cy - t / 2, t, t, "right", "Right"],
        [NX - t / 2, cy - t / 2, t, t, "enter", "OK"]]

# ---- the keyboard: four rows, ten places a row; each key's second character in its top-left corner
KY, KH, KG = 332, 30, 4.5  # first row, key height, gap between rows
X0, X1 = 12, W - 12
slot = (X1 - X0) / 10
rows = [
    [("q", "#"), ("w", "1"), ("e", "2"), ("r", "3"), ("t", "("), ("y", ")"), ("u", "_"), ("i", "-"), ("o", "+"), ("p", "@")],
    [("a", "*"), ("s", "4"), ("d", "5"), ("f", "6"), ("g", "/"), ("h", ":"), ("j", ";"), ("k", "'"), ("l", '"'), ("del", "")],
    [("alt", ""), ("z", "7"), ("x", "8"), ("c", "9"), ("v", "?"), ("b", "!"), ("n", ","), ("m", "."), ("$", ""), ("ret", "")],
    [("down", "", 1.5), ("aA", "0", 1.5), ("space", "", 3), ("&", "", 1), ("Sym", "", 1.5), ("ctrl", "", 1.5)],
]
LABEL = {"del": "del", "alt": "alt", "ret": "↵", "down": "▼", "aA": "aA", "space": "space", "Sym": "Sym", "ctrl": "ctrl"}
for r, row in enumerate(rows):
    y = KY + r * (KH + KG)
    x = X0
    for k in row:
        name, sec, span = (k + (1,))[:3] if len(k) == 2 else k
        w = slot * span - 2.4
        a(f'<g transform="translate({x + 1.2:.1f} {y})"><rect width="{w:.1f}" height="{KH}" rx="5" fill="url(#k)"/>'
          f'<path d="M5 1.1h{w - 10:.1f}" stroke="#fff" stroke-opacity=".32" stroke-width="1.1" stroke-linecap="round"/>')
        big = LABEL.get(name, name.upper() if len(name) == 1 and name.isalpha() else name)
        size = 12 if len(big) == 1 else 8.5
        a(f'<text x="{w / 2:.1f}" y="{KH - 8}" font-family="{FONT}" font-size="{size}" text-anchor="middle" fill="#f2f4f6" font-weight="600">{esc(big)}</text>')
        if sec:
            a(f'<text x="3.2" y="9" font-family="{FONT}" font-size="6.5" fill="#c9d0d6">{esc(sec)}</text>')
        a('</g>')
        key = {"del": "bksp", "ret": "enter", "space": " ", "down": "none", "aA": "shift", "alt": "alt", "Sym": "alt", "ctrl": "none"}.get(name, name)
        hot.append([round(x, 1), y, round(slot * span, 1), KH, key, big] + ([sec] if sec else []))
        x += slot * span
a(f'<circle cx="{W / 2}" cy="{H - 14}" r="1.6" fill="#2c2f33"/>')  # the microphone hole under the keyboard
a('</svg>')
SVG.write_text("\n".join(o) + "\n", encoding="utf-8")
KEYS.write_text("// Generated by tools/make_m9_art.py: where each button of site/img/radios/m9.svg is (viewBox units), the demo key\n"
                "// it presses, its name, and the second character it types with alt or Sym. Do not edit.\n"
                '"use strict";\nwindow.HX_M9_KEYS = ' + json.dumps([[round(v, 1) if isinstance(v, float) else v for v in h] for h in hot]) + ";\n",
                encoding="utf-8")
print(f"{SVG}: {SVG.stat().st_size} bytes, {len(hot)} buttons -> {KEYS}")
