// Hoptics Download page: stable, beta and testing firmware from ../channels.json (written by tools/make_channels.py
// when the site is published). Every file there is pinned to an exact commit with its SHA-256; before installing, this
// page downloads the file, checks that hash, and hands the installer only the bytes it checked. MIT licence.
"use strict";
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

const CHANNELS = ["stable", "beta", "testing"];
const PINNED = /^https:\/\/raw\.githubusercontent\.com\/Languskhan\/hoptics-mc\/[0-9a-f]{40}\/[A-Za-z0-9_][A-Za-z0-9._\/-]*$/;
const LOCAL = /^\.\.\/firmware\/[a-z0-9-]+\/[A-Za-z0-9_][A-Za-z0-9._-]*$/;
const MANIFEST = /^\.\.\/firmware\/[a-z0-9-]+\/manifest\.json$/;
const SHA = /^[0-9a-f]{64}$/;
const MAX = 16 * 1024 * 1024;
const okFile = (f) => f && typeof f.url === "string" && (PINNED.test(f.url) || LOCAL.test(f.url)) && SHA.test(f.sha256) && !f.url.includes("..", 3);
const canFlash = "serial" in navigator;
const WARN = {
  stable: null,
  beta: null,
  testing: ["Testing builds may not start, may behave oddly, and may never have run on a real board.", "Use a radio you can spare. Installing erases it. Send a log when something goes wrong: the testers' page records one for you."],
};

let data = null, chan = "beta", filter = "all";
const blobs = new Set(); // object URLs made for checked files, freed when the page moves on

function setChannel(c, push) {
  chan = CHANNELS.includes(c) ? c : "beta";
  if (push && location.hash !== "#" + chan) history.replaceState(null, "", "#" + chan);
  render();
}

function render() {
  const tabs = $("tabs");
  tabs.replaceChildren();
  for (const c of data.channels) {
    if (!CHANNELS.includes(c.id)) continue;
    const n = c.groups.filter((g) => !g.missing).length;
    const b = el("button", "tab ch-" + c.id);
    b.type = "button"; b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(c.id === chan));
    b.tabIndex = c.id === chan ? 0 : -1;
    b.append(el("i", "dot"), document.createTextNode(c.title), el("span", "count mono", String(n)));
    b.onclick = () => setChannel(c.id, true);
    b.onkeydown = (e) => { // arrows move between the tabs, as a tab list should
      const i = CHANNELS.indexOf(c.id), d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (d) { e.preventDefault(); setChannel(CHANNELS[(i + d + 3) % 3], true); tabs.querySelector("[aria-selected=true]").focus(); }
    };
    tabs.append(b);
  }
  for (const u of blobs) URL.revokeObjectURL(u);
  blobs.clear();
  const c = data.channels.find((x) => x.id === chan);
  const box = $("chan");
  box.replaceChildren();
  if (!c) { box.append(el("p", "sub", "Nothing here.")); return; }
  box.append(el("p", "blurb", c.blurb || ""));
  const w = WARN[chan];
  if (w) { const d = el("div", "warn " + chan); d.append(el("b", null, w[0] + " "), document.createTextNode(w[1])); box.append(d); }
  if (chan === "testing") {
    const p = el("p", "tools");
    p.append("Testers' tools: ", link("../testers/#wifi", "Wi-Fi over USB"), " · ", link("../testers/#log", "save a log"), " · ", link("../testers/guide.html", "the testers' guide"));
    box.append(p);
  }
  const chips = el("div", "chips");
  for (const [v, t] of [["all", "All nodes"], ["meshtastic", "Meshtastic"], ["meshcore", "MeshCore"]]) {
    const b = el("button", "chip", t); b.type = "button"; b.setAttribute("aria-pressed", String(filter === v));
    b.onclick = () => { filter = v; render(); }; chips.append(b);
  }
  box.append(chips);
  if (!canFlash) box.append(el("p", "note", "Installing needs Chrome or Edge on a computer. On this browser you can still download the files."));
  const grid = el("div", "dlgrid");
  for (const g of c.groups) if (filter === "all" || g.platform === filter) grid.append(card(g, c.id));
  if (!grid.children.length) grid.append(el("p", "sub", c.empty || "Nothing here for this filter."));
  box.append(grid);
}

function link(href, text) { const a = el("a", null, text); a.href = href; return a; }

function card(g, channel) {
  const c = el("article", "card fw");
  const top = el("div", "fwtop");
  if (g.img && /^\.\.\/mc-test\/img\/devices\/[a-z0-9]+\.svg$/.test(g.img)) { const i = el("img"); i.src = g.img; i.alt = ""; i.width = 56; i.height = 56; top.append(i); }
  const t = el("div");
  t.append(el("h3", null, g.name || g.project));
  const pills = el("div", "pills");
  pills.append(el("span", "pill " + (g.platform === "meshtastic" ? "mt" : "mc"), g.project || ""), el("span", "pill ch ch-" + channel, channel));
  t.append(pills);
  top.append(t); c.append(top);
  const ver = [g.version, g.commit ? g.commit.slice(0, 7) : "", g.date].filter(Boolean).join(" · ");
  if (ver) c.append(el("p", "ver mono", ver));
  if (g.note) c.append(el("p", "desc", g.note));
  if (g.missing) { c.append(el("p", "miss", g.missing)); return c; }
  const roles = (g.roles || []).filter((r) => r.manifest ? MANIFEST.test(r.manifest) : okFile(r.factory));
  if (!roles.length) { c.append(el("p", "miss", "No files for this build right now.")); return c; }
  let pick = null;
  if (roles.length > 1) {
    const lab = el("label", "role", "Role ");
    pick = el("select");
    roles.forEach((r, i) => { const o = el("option", null, r.name); o.value = String(i); pick.append(o); });
    lab.append(pick); c.append(lab);
  }
  const body = el("div", "rolebody");
  c.append(body);
  const show = () => roleBody(body, g, roles[pick ? +pick.value : 0]);
  if (pick) pick.onchange = show;
  show();
  return c;
}

function roleBody(box, g, r) {
  box.replaceChildren();
  if (r.note) box.append(el("p", "desc", r.note));
  if (r.status) box.append(el("p", "status", r.status));
  if (r.try && r.try.length) {
    box.append(el("p", "desc", "Things to try:"));
    const ul = el("ul", "try"); for (const t of r.try) ul.append(el("li", null, t)); box.append(ul);
  }
  const acts = el("div", "acts"), msg = el("p", "msg mono");
  const ins = document.createElement("esp-web-install-button");
  const go = el("button", "btn", "Connect and install"); go.slot = "activate"; ins.append(go);
  if (r.manifest) { // Hoptics MT: served from this site, with the release's own checks done when it was published
    ins.setAttribute("manifest", r.manifest); acts.append(ins);
  } else {
    const check = el("button", "btn", canFlash ? "Install" : "Check the file");
    check.type = "button";
    ins.hidden = true; acts.append(check, ins);
    check.onclick = async () => {
      check.disabled = true;
      try {
        const buf = await fetchChecked(r.factory, (t) => { msg.textContent = t; });
        const fw = URL.createObjectURL(new Blob([buf], { type: "application/octet-stream" }));
        const man = { name: (g.project || "Hoptics") + ": " + (g.name || "") + ", " + r.name, version: g.version || (g.commit || "").slice(0, 7),
          new_install_prompt_erase: true, new_install_improv_wait_time: 0, builds: [{ chipFamily: "ESP32-S3", parts: [{ path: fw, offset: 0 }] }] };
        const mu = URL.createObjectURL(new Blob([JSON.stringify(man)], { type: "application/json" }));
        blobs.add(fw); blobs.add(mu);
        msg.textContent = "✓ Checked: the file matches its SHA-256." + (canFlash ? " Plug the node in and press Connect and install." : "");
        msg.className = "msg mono ok";
        if (canFlash) { ins.setAttribute("manifest", mu); ins.hidden = false; check.hidden = true; }
      } catch (e) {
        msg.textContent = "Not installed: " + e.message;
        msg.className = "msg mono bad";
        check.disabled = false;
      }
    };
  }
  box.append(acts, msg);
  const dl = el("p", "dl");
  if (okFile(r.factory)) dl.append(link(r.factory.url, "Full file (.factory.bin)"));
  if (okFile(r.update)) dl.append(document.createTextNode("  ·  "), link(r.update.url, "Update file (.update.bin)"));
  box.append(dl);
  if (okFile(r.factory)) {
    const d = el("details", "sums"), s = el("summary", null, "SHA-256");
    d.append(s, el("code", null, "full    " + r.factory.sha256));
    if (okFile(r.update)) d.append(el("code", null, "update  " + r.update.sha256));
    box.append(d);
  }
}

// the file, read in full, then held to its published size and SHA-256: anything else is refused
async function fetchChecked(f, say) {
  if (!okFile(f)) throw new Error("this file isn't on the list");
  say("Downloading…");
  const res = await fetch(f.url, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
  if (!res.ok) throw new Error("download failed (" + res.status + ")");
  const total = f.size || +res.headers.get("Content-Length") || 0;
  const rd = res.body.getReader(), parts = [];
  let got = 0;
  for (;;) {
    const { value, done } = await rd.read();
    if (done) break;
    got += value.length;
    if (got > MAX) { rd.cancel(); throw new Error("the file is far bigger than it should be"); }
    parts.push(value);
    if (total) say("Downloading… " + Math.min(100, Math.round((got / total) * 100)) + "%");
  }
  if (f.size && got !== f.size) throw new Error("the file is the wrong size (" + got + " bytes, expected " + f.size + ")");
  const buf = new Uint8Array(got);
  let o = 0; for (const p of parts) { buf.set(p, o); o += p.length; }
  say("Checking…");
  const h = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", buf)), (b) => b.toString(16).padStart(2, "0")).join("");
  if (h !== f.sha256) throw new Error("the file doesn't match its published SHA-256, so it wasn't used");
  return buf;
}

fetch("../channels.json", { cache: "no-store" }).then((r) => { if (!r.ok) throw new Error(); return r.json(); }).then((d) => {
  if (!d || !Array.isArray(d.channels)) throw new Error();
  data = d;
  $("gen").textContent = d.generated ? "List updated " + d.generated : "";
  setChannel(location.hash.slice(1), false);
  window.addEventListener("hashchange", () => setChannel(location.hash.slice(1), false));
}).catch(() => { $("chan").replaceChildren(el("p", "sub", "The list didn't load. Reload the page.")); });
