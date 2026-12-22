#!/usr/bin/env python3
"""Announce new Hoptics builds in the Discord #firmware-updates channel.

Compares the Download page's list (site/channels.json, made by make_channels.py) with the list
from the last announcement, and posts one message per channel (Stable, Beta, Testing) that has
a new or changed build. Run by the Pages workflow after the site is deployed.

  notify_discord.py LAST.json NEW.json

The webhook URL comes from the DISCORD_UPDATES_WEBHOOK environment variable (a repo secret).
Without it, or without a previous list to compare with, nothing is posted. The URL is never printed.
Exit status 0 means everything that needed posting was posted (or nothing needed it).
"""
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

SITE = "https://languskhan.github.io/hoptics-mt/"
HOOK = re.compile(r"https://(?:discord|discordapp)\.com/api/webhooks/\d{17,20}/[A-Za-z0-9_-]{60,100}")
SHA256 = re.compile(r"[0-9a-f]{64}")

# Role IDs on the Hoptics Mesh server (not secret: anyone in the server can see them).
ALERTS = "1576845694839562391"   # Update Alerts: every stable and beta build
TESTER = "1576836857306808472"   # Tester: testing builds only
PROJECT_ROLE = {
    "Hoptics-MC": "1576845558583132200",
    "Hoptics-MC Lite": "1576845558583132200",
    "Hoptics MT": "1576845613016944681",
    "Hoptics M7": "1576845672970453073",
}
COLOR = {"stable": 0x34D399, "beta": 0x22D3EE, "testing": 0xFBBF24}
LABEL = {"stable": "Stable", "beta": "Beta", "testing": "Testing"}
MAX_CHANGES = 40  # more than this at once is a reshuffle of the list, not news: skip it


def load(path):
    try:
        with open(path, encoding="utf-8") as f:
            doc = json.load(f)
        return doc if isinstance(doc, dict) and isinstance(doc.get("channels"), list) else None
    except (OSError, ValueError):
        return None


def clean(s, limit):
    """Text from the list, made safe for Discord: no mentions, no markdown, bounded length."""
    s = re.sub(r"[\x00-\x1f\x7f]", " ", str(s or ""))
    s = s.replace("@", "@​").replace("<", "‹").replace(">", "›")
    s = re.sub(r"([\\*_~`|\[\]])", r"\\\1", s).strip()
    return s if len(s) <= limit else s[: limit - 1] + "…"


def fingerprint(g):
    """What identifies a build: the SHA-256 of every file it installs."""
    out = []
    for r in g.get("roles") or []:
        for kind in ("factory", "update"):
            h = ((r or {}).get(kind) or {}).get("sha256", "")
            if isinstance(h, str) and SHA256.fullmatch(h):
                out.append(h)
    return tuple(sorted(out))


def builds(doc):
    """{(channel id, group id): group} for every group that has files."""
    out = {}
    for ch in doc["channels"]:
        cid = ch.get("id")
        if cid not in LABEL:
            continue
        for g in ch.get("groups") or []:
            if isinstance(g, dict) and isinstance(g.get("id"), str) and fingerprint(g):
                out[(cid, g["id"])] = g
    return out


def changes(last, new):
    old = builds(last)
    news = {}
    for key, g in builds(new).items():
        if key not in old or fingerprint(old[key]) != fingerprint(g):
            news.setdefault(key[0], []).append(g)
    return news


def message(cid, groups):
    """One message for one channel: a line per project and version, with its boards."""
    lines, roles = {}, set()
    for g in groups:
        project = str(g.get("project") or "Hoptics")
        version = str(g.get("version") or "")
        lines.setdefault((project, version), []).append(str(g.get("name") or "")[:60])
        if cid == "testing":
            roles.add(TESTER)
        elif project in PROJECT_ROLE:
            roles.add(PROJECT_ROLE[project])
    if cid != "testing":
        roles.add(ALERTS)
    fields = []
    for (project, version), names in sorted(lines.items()):
        title = clean(project, 40) + (" · " + clean(version, 40) if version else "")
        fields.append({"name": title[:256], "value": clean(", ".join(names), 900) or "—", "inline": False})
    note = {
        "stable": "Settled firmware: the safe choice.",
        "beta": "The newest features, still being tested by the people who use them. Please report anything odd.",
        "testing": "Experimental: may never have run on a board yet. Use a radio you can spare.",
    }[cid]
    embed = {
        "title": f"📦 New {LABEL[cid]} firmware",
        "url": SITE + "download/#" + cid,
        "description": note + "\nInstall it from the Download page: it checks every file's SHA-256 before writing.",
        "color": COLOR[cid],
        "fields": fields[:20],
        "footer": {"text": "Hoptics · Download page"},
    }
    ids = sorted(r for r in roles if re.fullmatch(r"\d{17,20}", r))
    return {
        "username": "Hoptics Updates",
        "avatar_url": SITE + "img/hoptics-icon.png",
        "content": " ".join(f"<@&{r}>" for r in ids),
        "embeds": [embed],
        # Only these roles may be pinged: nothing in the list can mention anyone else.
        "allowed_mentions": {"parse": [], "roles": ids},
    }


def post(url, body):
    data = json.dumps(body).encode()
    for attempt in range(2):
        req = urllib.request.Request(url + "?wait=true", data=data, method="POST",
                                     headers={"Content-Type": "application/json",
                                              "User-Agent": "hoptics-site (+" + SITE + ")"})
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                return 200 <= r.status < 300
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt == 0:
                try:
                    wait = float(json.loads(e.read() or b"{}").get("retry_after", 2))
                except ValueError:
                    wait = 2
                time.sleep(min(max(wait, 0.5), 10))
                continue
            print(f"Discord said HTTP {e.code}")
            return False
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            print(f"Couldn't reach Discord: {type(e).__name__}")
            return False
    return False


def main(argv):
    if len(argv) != 3:
        print(__doc__)
        return 2
    url = os.environ.get("DISCORD_UPDATES_WEBHOOK", "").strip()
    if not url:
        print("No DISCORD_UPDATES_WEBHOOK secret: nothing posted.")
        return 0
    if not HOOK.fullmatch(url):
        print("DISCORD_UPDATES_WEBHOOK isn't a Discord webhook URL: nothing posted.")
        return 1
    last, new = load(argv[1]), load(argv[2])
    if new is None:
        print("The new list can't be read: nothing posted.")
        return 1
    if last is None:
        print("No earlier list to compare with: starting from this one, nothing posted.")
        return 0
    news = changes(last, new)
    total = sum(len(v) for v in news.values())
    if not total:
        print("No new builds.")
        return 0
    if total > MAX_CHANGES:
        print(f"{total} entries changed at once: treating it as a new list, nothing posted.")
        return 0
    ok = True
    for cid in ("stable", "beta", "testing"):
        if cid in news:
            sent = post(url, message(cid, news[cid]))
            print(f"{LABEL[cid]}: {len(news[cid])} new, {'posted' if sent else 'NOT posted'}")
            ok = ok and sent
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
