#!/usr/bin/env python3
"""Build the Download page's list (site/channels.json) from site/channels.src.json.

usage: make_channels.py <site-dir>

For every firmware on the page it finds the files where they are published right now and pins them: a Hoptics-MC
branch is resolved to the exact commit it points at, so the page links to that commit's files and never to a branch
(which could change under it), and every file carries the SHA-256 from the build's own SHA256SUMS. The page checks
that hash in the browser before it installs anything. Hoptics MT comes from this site's own firmware/ folder (written
by make_site.py from the latest release, just before this runs). A "release" source (the Hoptics P4 Console) is the newest
GitHub release of its own repository: its files are downloaded here, held to the .sha256 published beside them, and
served from this site, because a browser can't read GitHub's release downloads from another page. Every publish
(every few hours) fetches them again, so the copy can't fall behind the release.

A source that can't be read (GitHub down, a branch gone) is left out with a note, and the page says so; the site still
publishes. Set GH_TOKEN (the workflow's token) to avoid GitHub's limit on anonymous requests.
"""
import hashlib
import json
import os
import re
import struct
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


def api(path, repo=REPO):
    req = urllib.request.Request("https://api.github.com/repos/" + repo + path,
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


def latest_version(commit, files, upath):
    """The version in the .latest.json published beside an update file, or None (stock MeshCore roles only have "1")."""
    p = upath.removesuffix(".update.bin") + ".latest.json"
    if p not in files:
        return None
    try:
        v = json.loads(raw(commit, p)).get("version")
        return v if isinstance(v, str) and re.fullmatch(r"\d+\.\d+\.\d+[0-9A-Za-z.+-]{0,20}", v) else None
    except Exception as e:  # only a label: the build stays on the page without it
        print(f"  {p}: no version ({e})")
        return None


def branch_group(g):
    b = branch(g["source"]["branch"])
    if isinstance(b, str):
        return dict(meta(g), missing="The build server didn't answer. Try again later.")
    commit, date, files = b
    roles, version = [], None
    for r in g["roles"]:
        folder = "/".join(x for x in (g["source"]["dir"], r.get("dir", "")) if x)
        try:
            # a board build has a factory and an update image; a Linux package (the Cardputer Zero) has one file
            fpath, ver = find(files, folder, r["package"] if "package" in r else r["factory"])
            upath = None if "package" in r else find(files, folder, r["update"])[0]
            sumfile = f"{folder}/{r['sums']}" if folder else r["sums"]
            if not safe(sumfile) or sumfile not in files:
                raise ValueError(f"{sumfile} is missing")
            if not ver and r.get("version"):
                vf = f"{folder}/{r['version']}" if folder else r["version"]
                if vf in files:
                    v = raw(commit, vf).strip()
                    ver = v if re.fullmatch(r"[0-9A-Za-z.+-]{1,32}", v) else None
            if not ver and upath:
                ver = latest_version(commit, files, upath)
            version = version or ver
            role = {k: r[k] for k in ("key", "name", "note", "status", "try", "guide") if k in r}
            if ver:  # one board's roles can be on different versions (the dashboard has its own numbering)
                role["version"] = ver
            if upath is None:
                role["package"] = pinned(commit, files, fpath, sumfile)
            else:
                role |= {"factory": pinned(commit, files, fpath, sumfile), "update": pinned(commit, files, upath, sumfile)}
                if "launcher" in r:  # an extra: the build stays on the page without it
                    try:
                        role["launcher"] = pinned(commit, files, find(files, folder, r["launcher"])[0], sumfile)
                    except ValueError as e:
                        print(f"  {g['id']}/{r['key']}: no Launcher file ({e})")
            roles.append(role)
        except Exception as e:
            print(f"  {g['id']}/{r['key']}: left out ({e})")
    if not version and "version.txt" in files:  # no role names one: the hoptics-mc commit they were built from
        v = raw(commit, "version.txt").strip()
        version = "build " + v[:7] if SHA1.fullmatch(v) else None
    out = dict(meta(g), commit=commit, date=date, version=version, roles=roles)
    if not roles:
        out["missing"] = "No files for this build right now."
    return out


def release_group(g):
    """The newest release (beta releases included) that has the app image and its .sha256."""
    try:
        s = g["source"]["release"]
        repo, app_name, full_name = s["repo"], s["app"], s["full"]
        if not re.fullmatch(r"Languskhan/[A-Za-z0-9._-]+", repo):
            raise ValueError("bad repo name")
        rel = assets = None
        for x in api("/releases?per_page=10", repo):
            assets = {a["name"]: a for a in x["assets"]}
            if not x["draft"] and app_name in assets and app_name + ".sha256" in assets:
                rel = x
                break
        if not rel:
            raise ValueError("no release with " + app_name + " and its .sha256 yet")

        def get(name, cap):
            u = assets[name]["browser_download_url"]
            if not u.startswith(f"https://github.com/{repo}/releases/download/"):
                raise ValueError(f"{name}: odd address")
            with urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "hoptics-site"}), timeout=120) as r:
                d = r.read(cap + 1)
            if len(d) > cap:
                raise ValueError(f"{name}: too big")
            return d

        def checked(name):
            want = get(name + ".sha256", 4096).decode("ascii", "replace").split()
            if not want or not SHA256.fullmatch(want[0].lower()):
                raise ValueError(f"{name}.sha256 can't be read")
            d = get(name, MAX_IMAGE)
            if hashlib.sha256(d).hexdigest() != want[0].lower():
                raise ValueError(f"{name} doesn't match its .sha256")
            return d

        gid = g["id"]
        if not re.fullmatch(r"[a-z0-9-]+", gid):
            raise ValueError("bad id")
        out = os.path.join(site, "firmware", gid)
        os.makedirs(out, exist_ok=True)

        def put(name, d):
            with open(os.path.join(out, name), "wb") as f:
                f.write(d)
            return {"url": f"../firmware/{gid}/{name}", "sha256": hashlib.sha256(d).hexdigest(), "size": len(d)}

        app = checked(app_name)
        if len(app) < 24 or app[0] != 0xE9 or struct.unpack_from("<H", app, 12)[0] != s["chip_id"]:
            raise ValueError(app_name + " isn't an app image for this chip")
        role = dict(g["roles"][0], update=put(app_name, app))
        if full_name in assets:
            parts = split_full(checked(full_name), app)
            role |= {"chip": s["chip"], "parts": [dict(put(n, d), offset=o) if n != app_name else dict(role["update"], offset=o)
                                                  for n, o, d in parts(app_name)]}
        else:  # the app alone can't start a board that has never run Hoptics: no bootloader or partition table in it
            print(f"  {gid}: no {full_name} in the release, so only the update file is offered")
            role |= {"package": role["update"], "status": g["app_only"]}
        tag = re.sub(r"[^0-9A-Za-z.+-]", "", rel["tag_name"])[:32].removeprefix("v")
        notes = re.sub(r"[^\S\n]+", " ", re.sub(r"[\x00-\x09\x0b-\x1f\x7f]", "", rel.get("body") or "")).strip()[:6000]
        return dict(meta(g), version=tag, date=str(rel["published_at"])[:10], notes=notes,
                    release=f"https://github.com/{repo}/releases/tag/{rel['tag_name']}", roles=[role])
    except Exception as e:
        print(f"{g['id']}: not available ({e})")
        return dict(meta(g), missing="The release isn't available right now.")


def split_full(full, app):
    """A merged image cut around the settings area, so a USB install without erasing keeps the settings."""
    table = {}
    for i in range(0x8000, 0x8C00, 32):
        e = full[i:i + 32]
        if e[:2] != b"\xaa\x50":
            break
        table[e[12:28].split(b"\0")[0].decode("ascii", "replace")] = struct.unpack("<II", e[4:12])
    nvs, ota, slot = table["nvs"], table["otadata"], table["ota_0"]
    if not 0x8000 < nvs[0] < nvs[0] + nvs[1] <= ota[0] < ota[0] + ota[1] <= slot[0] or len(app) > slot[1]:
        raise ValueError("unexpected partition table")
    if full[slot[0]:slot[0] + len(app)] != app:
        raise ValueError("the full image and the app image aren't the same build")
    return lambda name: [("boot.bin", 0, full[:nvs[0]]), ("otadata.bin", ota[0], b"\xff" * ota[1]), (name, slot[0], app)]


def meta(g):
    return {k: g[k] for k in ("id", "project", "platform", "radio", "name", "img", "note") if k in g}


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
        role = {"key": "mt", "guide": "mt", "name": "Hoptics MT (Meshtastic " + str(r.get("meshtastic", "")) + ")",
                "manifest": f"../firmware/{bid}/manifest.json"}
        for kind in ("factory", "update", "launcher"):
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
        groups += mt_groups(g) if g.get("mt") else [(release_group if "release" in g.get("source", {}) else branch_group)(g)]
    page["channels"].append({k: ch[k] for k in ("id", "title", "blurb", "empty") if k in ch} | {"groups": groups})
    print(f"{ch['id']}: {len(groups)} entries, {sum(len(x.get('roles', [])) for x in groups)} images")

with open(os.path.join(site, "channels.json"), "w", encoding="utf-8") as f:
    json.dump(page, f, indent=1, ensure_ascii=False)
