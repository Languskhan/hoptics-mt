#!/usr/bin/env python3
"""Makes the web dashboard demo for the website's Try page from the real page (web/hoptics.html).

The page is the same as the radio serves, with three changes: a strict CSP for the website, the shim
(site/try/web-mt.js) loaded first so the page's requests are answered by the Hoptics MT demo running in the
browser instead of a radio, and a line on the sign-in box saying it is a demo. Run after changing the page:

  tools/make_web_demo.py web/hoptics.html site/try/web-mt.html [--device site/img/radios/v4r8kit-thumb.svg]
"""
import base64
import re
import sys

args = sys.argv[1:]
device = None
if "--device" in args:
    i = args.index("--device")
    device = args[i + 1]
    del args[i:i + 2]
src, dst = args
html = open(src, encoding="utf-8").read()

CSP = ("default-src 'none'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; "
       "img-src 'self' data:; font-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'")
head = ('<meta http-equiv="Content-Security-Policy" content="' + CSP + '">\n'
        '<meta name="referrer" content="no-referrer">\n'
        '<meta name="robots" content="noindex">\n'
        '<script src="web-mt.js"></script>\n')
if html.count("<head>") != 1:
    sys.exit("make_web_demo.py: expected one <head>")
if "Content-Security-Policy" in html:
    sys.exit("make_web_demo.py: the page has its own CSP now: merge it with the demo's")
html = html.replace("<head>", "<head>\n" + head, 1)

hint = '<div class="sub">Enter the 6-digit PIN shown on the radio under Settings &gt; Connect &gt; Web page.</div>'
if html.count(hint) != 1:
    sys.exit("make_web_demo.py: the sign-in line changed: update the demo's note")
html = html.replace(hint, hint.replace('<div class="sub">', '<div class="sub"><b>Demo:</b> the demo radio shows its PIN, 123456, under Settings &gt; Connect &gt; Web page on the Try page; any six digits sign you in here. '
                                       'Everything here is made up, and nothing leaves this page. '), 1)

# the website's CSP keeps the map pictures (USGS tiles) out: draw the nodes on the plain background and say so
tiles = "function mapTilesDraw(g,w,h,S,cwx,cwy,L,alpha){"
maphead = "<small>every node with a position; drag to move, scroll or pinch to zoom, click a node</small>"
if html.count(tiles) != 1 or html.count(maphead) != 1:
    sys.exit("make_web_demo.py: the map code changed: update the demo's no-tiles change")
html = html.replace(tiles, tiles + " return; // demo: no map pictures", 1)
html = html.replace(maphead, maphead.replace("</small>", ". <b>Demo:</b> on a radio the map pictures load from the internet; "
                                             "here you see the nodes only.</small>"), 1)

if device:
    svg = open(device, encoding="utf-8").read()
    if re.search(r"<script|<foreignObject|\son\w+\s*=|javascript:", svg, re.I):
        sys.exit(f"{device}: scripts, event handlers or foreignObject are not allowed in the device drawing")
    svg = re.sub(r">\s+<", "><", svg.strip())
    pic = '<img class="devpic" alt="" src="data:image/svg+xml;base64,' + base64.b64encode(svg.encode("utf-8")).decode("ascii") + '">'
    html, n = re.subn(r"<!--HX_DEVICE-->.*?<!--/HX_DEVICE-->", lambda _: pic, html, flags=re.S)
    if n != 1:
        sys.exit("device block not found in the page")

open(dst, "w", encoding="utf-8").write(html)
print(f"{dst}: {len(html.encode('utf-8'))} bytes")
