#!/usr/bin/env python3
"""Build the Download page's list (site/channels.json) from site/channels.src.json.

usage: make_channels.py <site-dir>

For every firmware on the page it finds the files where they are published right now and pins them: a Hoptics-MC
branch is resolved to the exact commit it points at, so the page links to that commit's files and never to a branch
(which could change under it), and every file carries the SHA-256 from the build's own SHA256SUMS. The page checks
that hash in the browser before it installs anything. Hoptics MT comes from this site's own firmware/ folder (written
by make_site.py from the latest release, just before this runs).

A source that can't be read (GitHub down, a branch gone) is left out with a note, and the page says so; the site still
publishes. Set GH_TOKEN (the workflow's token) to avoid GitHub's limit on anonymous requests.
"""
import hashlib
import json
import os
import re
import sys
import time
import urllib.request

site = sys.argv[1]
src = json.load(open(os.path.join(site, "channels.src.json"), encoding="utf-8"))
REPO = src["repo"]
if not re.fullmatch(r"[A-Za-z0-9-]+/[A-Za-z0-9._-]+", REPO):
    sys.exit("bad repo name")

SHA1 = re.compile(r"[0-9a-f]{40}")
SHA256 = re.compile(r"[0-9a-f]{64}")
SAFE_PATH = re.compile(r"[A-Za-z0-9_][A-Za-z0-9._/-]*")
MAX_IMAGE = 16 * 1024 * 1024  # the biggest flash on these boards


def api(path):
    req = urllib.request.Request("https://api.github.com/repos/" + REPO + path,
                                 headers={"Accept": "application/vnd.github+json", "User-Agent": "hoptics-site"})
    tok = os.environ.get("GH_TOKEN")
    if tok:
        req.add_header("Authorization", "Bearer " + tok)
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r)
        except Exception as e:  # a hiccup: try again, then give up on this source only
            if attempt == 2:
                raise
            print(f"  retrying {path}: {e}")
            time.sleep(3)


def raw(commit, path):
    with urllib.request.urlopen(urllib.request.Request(
            f"https://raw.githubusercontent.com/{REPO}/{commit}/{path}", headers={"User-Agent": "hoptics-site"}),
            timeout=30) as r:
        return r.read(65536).decode("utf-8", "replace")


def safe(path):
    return bool(path) and SAFE_PATH.fullmatch(path) is not None and ".." not in path.split("/")


branches = {}  # branch -> (commit, date, {path: size}) or an error string


def branch(name):
    if name not in branches:
        try:
            if not re.fullmatch(r"[A-Za-z0-9._/-]+", name):
                raise ValueError("bad branch name")
            b = api("/branches/" + name)
            commit = b["commit"]["sha"]
            if not SHA1.fullmatch(commit):
                raise ValueError("bad commit")
            date = b["commit"]["commit"]["committer"]["date"][:10]
            tree = api(f"/git/trees/{commit}?recursive=1")
            files = {t["path"]: t.get("size", 0) for t in tree["tree"] if t["type"] == "blob"}
            branches[name] = (commit, date, files)
            print(f"{name}: {commit[:7]} ({date}), {len(files)} files")
        except Exception as e:
            branches[name] = f"{e}"
            print(f"{name}: not available ({e})")
    return branches[name]


sums_cache = {}


def sums(commit, path):
    key = (commit, path)
    if key not in sums_cache:
        out = {}
        for line in raw(commit, path).splitlines():
            p = line.split()
            if len(p) == 2 and SHA256.fullmatch(p[0]):
                out[p[1].lstrip("*")] = p[0]
        sums_cache[key] = out
    return sums_cache[key]


def find(files, folder, spec):
    """The one file in folder named spec (or matching 're:<pattern>'): (path, version or None)."""
    if spec.startswith("re:"):
        pat = re.compile(spec[3:])
        hits = []
        for p in files:
            d, _, n = p.rpartition("/")
            m = pat.fullmatch(n)
            if d == folder and m:
                hits.append((p, m.groupdict().get("ver")))
        if len(hits) != 1:
            raise ValueError(f"{len(hits)} files match {spec} in {folder or '/'}")
        return hits[0]
    p = f"{folder}/{spec}" if folder else spec
    if p not in files:
        raise ValueError(f"{p} is missing")
    return p, None


def pinned(commit, files, path, sumfile):
    if not safe(path):
        raise ValueError(f"unsafe path {path!r}")
    size = files[path]
    if not 0 < size <= MAX_IMAGE:
        raise ValueError(f"{path}: odd size {size}")
    h = sums(commit, sumfile).get(path.rpartition("/")[2])
    if not h:
        raise ValueError(f"{path} is not in {sumfile}")
    return {"url": f"https://raw.githubusercontent.com/{REPO}/{commit}/{path}", "sha256": h, "size": size}


def branch_group(g):
    b = branch(g["source"]["branch"])
    if isinstance(b, str):
        return dict(meta(g), missing="The build server didn't answer. Try again later.")
    commit, date, files = b
    roles, version = [], None
    for r in g["roles"]:
        folder = "/".join(x for x in (g["source"]["dir"], r.get("dir", "")) if x)
        try:
            fpath, ver = find(files, folder, r["factory"])
            upath, _ = find(files, folder, r["update"])
            sumfile = f"{folder}/{r['sums']}" if folder else r["sums"]
            if not safe(sumfile) or sumfile not in files:
                raise ValueError(f"{sumfile} is missing")
            if not ver and r.get("version"):
                vf = f"{folder}/{r['version']}"
                if vf in files:
                    v = raw(commit, vf).strip()
                    ver = v if re.fullmatch(r"[0-9A-Za-z.+-]{1,32}", v) else None
            version = version or ver
            roles.append({k: r[k] for k in ("key", "name", "note", "status", "try") if k in r}
                         | {"factory": pinned(commit, files, fpath, sumfile),
                            "update": pinned(commit, files, upath, sumfile)})
        except Exception as e:
            print(f"  {g['id']}/{r['key']}: left out ({e})")
    if not version and "version.txt" in files:  # the bare boards' branches: the hoptics-mc commit they were built from
        v = raw(commit, "version.txt").strip()
        version = "build " + v[:7] if SHA1.fullmatch(v) else None
    out = dict(meta(g), commit=commit, date=date, version=version, roles=roles)
    if not roles:
        out["missing"] = "No files for this build right now."
    return out


def meta(g):
    return {k: g[k] for k in ("id", "project", "platform", "name", "img", "note") if k in g}


def sha_file(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for c in iter(lambda: f.read(1 << 20), b""):
            h.update(c)
    return h.hexdigest()


IMG = [("heltec-v4-r8", "v4r8"), ("heltec-v4", "v4"), ("t-deck", "tdeck"), ("thinknode-m9", "m9")]  # most specific first


def mt_groups(g):
    """Hoptics MT: one entry per board in this site's firmware/ (the latest release), named as nodes.json names it."""
    try:
        ver = json.load(open(os.path.join(site, "firmware", "version.json")))
        nodes = {n["id"]: n for n in json.load(open(os.path.join(site, "nodes.json")))["nodes"]}
    except (OSError, ValueError, KeyError) as e:
        print(f"Hoptics MT: no release files ({e})")
        return [dict(meta(g), id="mt", name="Hoptics MT", missing="The release files aren't on the site right now.")]
    out = []
    for bid, r in ver.get("boards", {}).items():
        n = nodes.get(bid)
        if not n or n.get("status") != "available" or not safe(bid):
            continue
        d = os.path.join(site, "firmware", bid)
        role = {"key": "mt", "name": "Hoptics MT (Meshtastic " + str(r.get("meshtastic", "")) + ")",
                "manifest": f"../firmware/{bid}/manifest.json"}
        for kind in ("factory", "update"):
            f = r.get(kind)
            if f and safe(f) and os.path.exists(os.path.join(d, f)):
                role[kind] = {"url": f"../firmware/{bid}/{f}", "sha256": sha_file(os.path.join(d, f)),
                              "size": os.path.getsize(os.path.join(d, f))}
        img = next((f"../mc-test/img/devices/{v}.svg" for k, v in IMG if k in bid), None)
        out.append(dict(meta(g), id="mt-" + bid, name=n["name"], note=n.get("detail", ""), version=ver.get("tag"),
                        img=img, roles=[role]))
    return out


page = {"generated": time.strftime("%Y-%m-%d %H:%M UTC", time.gmtime()), "channels": []}
for ch in src["channels"]:
    groups = []
    for g in ch["groups"]:
        groups += mt_groups(g) if g.get("mt") else [branch_group(g)]
    page["channels"].append({k: ch[k] for k in ("id", "title", "blurb", "empty") if k in ch} | {"groups": groups})
    print(f"{ch['id']}: {len(groups)} entries, {sum(len(x.get('roles', [])) for x in groups)} images")

with open(os.path.join(site, "channels.json"), "w", encoding="utf-8") as f:
    json.dump(page, f, indent=1, ensure_ascii=False)

# The lists the firmware's own "Check for updates" reads: one small text file per channel, board and role, at
# update/<channel>/<device>/<role>.txt (hoptics-mc hoptics/net/hx_update.h reads them strictly). A group's "device"
# names its board the same way on every channel (the firmware is built with it); it defaults to the group's id.
SITE_URL = "https://languskhan.github.io/hoptics-mt/"
WORD = re.compile(r"[a-z0-9-]{1,39}")
ROLE = re.compile(r"[A-Za-z0-9_-]{1,39}")
VERSION = re.compile(r"[0-9A-Za-z.+ -]{1,32}")
src_groups = {g["id"]: g for ch in src["channels"] for g in ch["groups"]}
written = 0
for ch in page["channels"]:
    for g in ch["groups"]:
        dev = src_groups.get(g["id"], {}).get("device") or g["id"]
        if not WORD.fullmatch(dev):
            continue
        for r in g.get("roles", []):
            u = r.get("update")
            if not u or not ROLE.fullmatch(r.get("key", "")):
                continue
            url = u["url"]
            if url.startswith("../"):
                url = SITE_URL + url[3:]
            ver = str(g.get("version") or "").lstrip("v") or "unknown"
            if not VERSION.fullmatch(ver) or not SHA256.fullmatch(u["sha256"]) or not (65536 <= u["size"] <= MAX_IMAGE):
                print(f"  update list {ch['id']}/{dev}/{r['key']}: left out (odd version, hash or size)")
                continue
            if not (url.startswith(SITE_URL) or url.startswith(f"https://raw.githubusercontent.com/{REPO}/")
                    or url.startswith("https://raw.githubusercontent.com/Languskhan/hoptics-mt/")):
                continue
            d = os.path.join(site, "update", ch["id"], dev)
            os.makedirs(d, exist_ok=True)
            with open(os.path.join(d, r["key"] + ".txt"), "w", encoding="ascii", newline="\n") as f:
                f.write(f"hoptics-update 1\ndevice={dev}\nrole={r['key']}\nversion={ver}\nsize={u['size']}\n"
                        f"sha256={u['sha256']}\nurl={url}\n")
            written += 1
print(f"update lists: {written}")
