// Hoptics Download page: stable, beta and testing firmware from ../channels.json (written by tools/make_channels.py
// when the site is published). Every file there is pinned to an exact commit with its SHA-256; before installing, this
// page downloads the file, checks that hash, and hands the installer only the bytes it checked. MIT licence.
// The page is radio first: pick a radio, then one of the firmwares built for it in the chosen channel.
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

// The radios, in shelf order. Pictures live in ../img/radios/ (fixed names, never taken from channels.json).
const RADIOS = [
  { id: "tdeck", name: "T-Deck Plus", full: "LilyGO T-Deck Plus", mk: "LILYGO", thumb: true, specs: ['2.8" touch screen', "QWERTY keyboard", "Trackball", "GPS", "microSD"] },
  { id: "m9", name: "ThinkNode M9", full: "Elecrow ThinkNode M9", mk: "ELECROW", specs: ['2.4" screen', "Keyboard", "GPS", "Antennas inside"] },
  { id: "v4kit", tall: true, name: "V4 Expansion Kit", full: "Heltec V4 Expansion Kit", mk: "HELTEC", thumb: true, specs: ['2.8" touch case', "WiFi LoRa 32 V4 inside"] },
  { id: "v4r8kit", tall: true, name: "V4-R8 Kit V2", full: "Heltec V4-R8 Expansion Kit V2", mk: "HELTEC", thumb: true, specs: ['2.8" touch case', "microSD", "GNSS", "8 MB PSRAM"] },
  { id: "v4", name: "V4 (board alone)", full: "Heltec WiFi LoRa 32 V4", mk: "HELTEC", img: "board", specs: ['0.96" OLED or none', "One button", "Wi-Fi web page"] },
  { id: "v4r8", name: "V4-R8 (board alone)", full: "Heltec WiFi LoRa 32 V4-R8", mk: "HELTEC", img: "board", specs: ['0.96" OLED or none', "One button", "8 MB PSRAM"] },
  { id: "crowpanel", name: 'CrowPanel 10.1"', full: 'Elecrow CrowPanel Advanced 10.1"', mk: "ELECROW", wide: true, soon: true,
    specs: ['10.1" 1024×600 touch', "ESP32-P4", "Wi-Fi 6", "Plug-in LoRa module"],
    soonText: "Hoptics for the CrowPanel is on the bench. The screen shown is the plan: one live map with the mesh, APRS, the balloon and ISS passes, next to mesh health, space weather, top repeaters and a live feed. Alerts pop up ready to send to #alerts, and only go out when you press the button." },
  { id: "m7", tall: true, name: "ThinkNode M7", full: "Elecrow ThinkNode M7", mk: "ELECROW", thumb: true, specs: ["No screen", "PoE / Ethernet", "Hoptics web dashboard"] },
];
const RADIO_IDS = new Set(RADIOS.map((r) => r.id));
const pic = (r, small) => "../img/radios/" + (r.img || r.id) + (small && r.thumb ? "-thumb" : "") + ".svg";

// Which radio a build is for: its "radio" field if it has a known one, else worked out from its name (most specific first).
function radioOf(g) {
  if (typeof g.radio === "string" && RADIO_IDS.has(g.radio)) return g.radio;
  const n = String(g.name || "") + " " + String(g.id || "");
  if (/t-deck/i.test(n)) return "tdeck";
  if (/m9/i.test(n)) return "m9";
  if (/m7/i.test(n)) return "m7";
  if (/crowpanel/i.test(n)) return "crowpanel";
  if (/v4-?r8/i.test(n)) return /kit|expansion/i.test(n) ? "v4r8kit" : "v4r8";
  if (/v4/i.test(n)) return /kit|expansion/i.test(n) ? "v4kit" : "v4";
  return null;
}

let data = null, chan = "beta", radio = "tdeck", pickFw = null;
const blobs = new Set(); // object URLs made for checked files, freed when the page moves on

function setChannel(c, push) {
  chan = CHANNELS.includes(c) ? c : "beta";
  if (push && location.hash !== "#" + chan) history.replaceState(null, "", "#" + chan);
  // a new channel: stay on the chosen radio if it has builds here, else move to the first radio that does
  const ch = data.channels.find((x) => x.id === chan);
  if (!builds(ch, radio).length) { const f = RADIOS.find((r) => builds(ch, r.id).length); if (f) radio = f.id; }
  pickFw = null;
  render();
}

const builds = (c, id) => (c ? c.groups.filter((g) => !g.missing && radioOf(g) === id) : []);
const chanColor = { stable: "var(--mint)", beta: "#fb923c", testing: "#f87171" };
const tagOf = (g) => (g.platform === "meshtastic" ? ["t-mt", "MT"] : ["t-mc", "MC"]);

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
  if (!canFlash) box.append(el("p", "flashnote", "Installing needs Chrome or Edge on a computer. On this browser you can still download the files."));

  if (!RADIO_IDS.has(radio)) radio = RADIOS[0].id;

  const shelf = el("div", "shelf");
  for (const r of RADIOS) {
    const list = builds(c, r.id);
    const b = el("button", "rcard"); b.type = "button";
    b.setAttribute("aria-pressed", String(r.id === radio));
    if (!list.length && !r.soon) { b.disabled = true; b.title = "Nothing for this radio in " + (c.title || chan); }
    const art = el("div", "art"), im = el("img"); im.src = pic(r, true); im.alt = ""; art.append(im);
    const tags = el("div", "fwtags");
    for (const k of new Set(list.map((g) => tagOf(g).join("|")))) { const [cl, t] = k.split("|"); tags.append(el("span", cl, t)); }
    if (r.soon) tags.append(el("span", "t-soon", "SOON"));
    b.append(art, el("div", "mk mono", r.mk), el("div", "nm", r.name), tags);
    b.onclick = () => { // on a narrow screen the details are below the cards: bring them into view
      radio = r.id; pickFw = null; render();
      if (window.matchMedia("(max-width: 1000px)").matches) { const d = document.querySelector(".dpanel"); if (d) d.scrollIntoView({ behavior: "smooth", block: "start" }); }
    };
    shelf.append(b);
  }
  if (!c.groups.length) box.append(el("p", "sub", c.empty || "Nothing in this channel yet."));
  box.append(shelf, panel(c, RADIOS.find((r) => r.id === radio)));
}

function panel(c, r) {
  const p = el("div", "dpanel");
  const show = el("div", "show"), im = el("img");
  im.src = pic(r, false); im.alt = r.full; if (r.wide) im.className = "wide"; else if (r.tall) im.className = "tall"; // full-length antennas need more height
  show.append(im);
  const info = el("div", "info");
  info.append(el("div", "maker mono", r.mk), el("h3", null, r.full));
  const sp = el("div", "specs"); for (const s of r.specs) sp.append(el("span", null, s)); info.append(sp);
  p.append(show, info);
  const list = builds(c, r.id);
  if (!list.length) { info.append(el("p", "desc", r.soon ? r.soonText : "Nothing for this radio in this channel yet.")); return p; }
  // no firmware picked yet: start on the one the page switch shows (Meshtastic or MeshCore)
  const wantMt = document.documentElement.dataset.fw !== "mc";
  const g = list.find((x) => x.id === pickFw) || list.find((x) => (x.platform === "meshtastic") === wantMt) || list[0];
  if (list.length > 1) {
    const pick = el("div", "fwpick"); pick.setAttribute("role", "radiogroup"); pick.setAttribute("aria-label", "Firmware");
    for (const x of list) {
      const o = el("button", "fwopt"); o.type = "button"; o.setAttribute("role", "radio"); o.setAttribute("aria-checked", String(x === g));
      o.style.setProperty("--c", x.platform === "meshtastic" ? "var(--cyan)" : "var(--violet)");
      const t = el("div", "t"), cp = el("span", "chpill", chan); cp.style.setProperty("--c", chanColor[chan]);
      t.append(el("b", null, x.project || "Hoptics"), cp);
      o.append(t, el("div", "v mono", verLine(x) || (x.platform === "meshtastic" ? "Meshtastic" : "MeshCore")));
      o.onclick = () => { pickFw = x.id; render(); };
      pick.append(o);
    }
    info.append(pick);
  } else {
    const t = el("div", "fwpick"), o = el("div", "fwopt"); o.setAttribute("aria-checked", "true");
    o.style.setProperty("--c", g.platform === "meshtastic" ? "var(--cyan)" : "var(--violet)");
    const h = el("div", "t"), cp = el("span", "chpill", chan); cp.style.setProperty("--c", chanColor[chan]);
    h.append(el("b", null, g.project || "Hoptics"), cp); o.append(h, el("div", "v mono", verLine(g)));
    t.append(o); info.append(t);
  }
  if (g.note) info.append(el("div", "tipbox", g.note));
  const roles = (g.roles || []).filter((x) => x.manifest ? MANIFEST.test(x.manifest) : okFile(x.factory));
  if (!roles.length) { info.append(el("p", "miss", "No files for this build right now.")); return p; }
  let sel = null;
  if (roles.length > 1) {
    const lab = el("label", "role", "Role");
    sel = el("select");
    roles.forEach((x, i) => { const o = el("option", null, x.name); o.value = String(i); sel.append(o); });
    lab.append(sel); info.append(lab);
  }
  const body = el("div", "rolebody");
  info.append(body);
  const showRole = () => roleBody(body, g, roles[sel ? +sel.value : 0]);
  if (sel) sel.onchange = showRole;
  showRole();
  return p;
}

const verLine = (g) => [g.version, g.commit ? g.commit.slice(0, 7) : "", g.date].filter(Boolean).join(" · ");

function link(href, text) { const a = el("a", null, text); a.href = href; return a; }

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
  box.append(acts, msg, howTo(g, r));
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

// Step-by-step install, and how this build updates itself over Wi-Fi afterwards: for every radio and role
function howTo(g, r) {
  const id = radioOf(g), proj = String(g.project || ""), key = String(r.key || "");
  const mt = g.platform === "meshtastic", lite = /Lite/.test(proj), m7 = id === "m7";
  const dash = m7 && /^Hoptics_M7/.test(key), hopticsLite = lite && key === "companion-ble";
  const boot = {
    tdeck: "If Chrome doesn't list it: switch it off, hold the trackball down and plug it in.",
    m9: "If Chrome doesn't list it: try another cable or USB port, then see Elecrow's guide for its download mode.",
    v4kit: "If Chrome doesn't list it: hold PRG, tap RST, then let go of PRG.",
    v4r8kit: "If Chrome doesn't list it: hold PRG, tap RST, then let go of PRG.",
    v4: "If Chrome doesn't list it: hold PRG, tap RST, then let go of PRG.",
    v4r8: "If Chrome doesn't list it: hold PRG, tap RST, then let go of PRG.",
    m7: "If Chrome doesn't list it: try another cable or USB port, then see Elecrow's guide for its download mode.",
  }[id];
  const first = mt ? "Then on the radio: Settings → Radio, pick your region and your mesh's preset (the setup guide walks you through it)."
    : m7 ? "Then plug it into your network (PoE or Ethernet) and open http://<its IP>/hoptics. No network yet? Hold its button 5 s for the setup hotspot."
    : lite ? (key === "companion-ble" ? "Then pair it with the MeshCore app (Bluetooth PIN 123456 on a board with no screen, until you change it)." : "Then set it up from the MeshCore app or its own setup page, as for stock MeshCore.")
    : "Then on the radio: More → Radio, pick your country's band and your mesh's preset.";
  const steps = [
    "Use Chrome or Edge on a computer, and a USB cable that carries data.",
    "Plug the radio in, press Install here, then Connect, and pick its port." + (boot ? " " + boot : ""),
    "First install: say yes to erasing. Updating the same firmware: say no, and your settings, contacts and messages stay.",
    "Wait for Done (about a minute); the radio restarts by itself. " + first,
  ];
  let wifi;
  if (mt) wifi = ["On the radio: Settings → System → Check for updates (needs Wi-Fi with internet).",
    "It downloads the newest Beta build for this radio and checks its SHA-256, then asks: tap Install (Not now keeps what you have; no answer in two minutes means no).",
    "It restarts into the update on trial. If the new build doesn't start properly, it goes back to the one it had by itself.",
    "The first Wi-Fi update replaces Meshtastic's own OTA loader, so the Meshtastic app's update button stops working until your next USB install."];
  else if (dash) wifi = ["On its dashboard: System → Updates → Check for updates (or Update with a .update.bin file).",
    "The M7 checks the file, then waits for you: its green LED double-blinks. Press its button twice, quickly, within two minutes to install. Hold it for 2 s to refuse.",
    "It restarts into the update, and goes back to the last build by itself if the new one can't stay up."];
  else if (hopticsLite) wifi = ["Turn on its web page and sign in, then Device → Firmware update → Check for updates (pick Stable, Beta or Testing there).",
    "The board downloads the build and checks its SHA-256, then waits for you: its LED blinks fast (and the small screen, if it has one, asks Install?). Click the button twice to install; hold it to refuse. No answer in two minutes means no.",
    "It restarts into the update on trial, and goes back to the build it had if the new one doesn't start properly."];
  else if (lite || m7) wifi = ["This role is stock MeshCore, without the Hoptics web page: update it here over USB (say no to erasing)."];
  else wifi = ["On the radio: More → System → Check for updates, or on its web page: Device → Firmware update → Check for updates (needs Wi-Fi with internet; pick Stable, Beta or Testing on the page).",
    "It downloads the newest build for this radio and checks its SHA-256, then asks on the screen: tap Install (Not now keeps what you have; no answer in two minutes means no).",
    "It restarts into the update on trial, and goes back to the build it had by itself if the new one doesn't start properly."];
  const d = el("details", "howto"), sum = el("summary", null, "How to install, and update over Wi-Fi later");
  const ol = el("ol", "try"); for (const t of steps) ol.append(el("li", null, t));
  const ol2 = el("ol", "try"); for (const t of wifi) ol2.append(el("li", null, t));
  d.append(sum, el("p", "desc", "Install over USB"), ol, el("p", "desc", "Update over Wi-Fi"), ol2);
  return d;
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
  // the hero's numbers, from the same list (text only)
  const all = d.channels.flatMap((c) => (Array.isArray(c.groups) ? c.groups : [])).filter((g) => !g.missing);
  const ready = new Set(all.map(radioOf).filter(Boolean));
  $("s-radios").textContent = String(ready.size);
  $("s-builds").textContent = String(all.length);
  const beta = d.channels.find((c) => c.id === "beta");
  const mt = beta && beta.groups.find((g) => g.platform === "meshtastic" && !g.missing && g.version);
  const mc = beta && beta.groups.find((g) => g.project === "Hoptics-MC" && !g.missing && g.version);
  if (mt) $("v-mt").textContent = "Meshtastic · " + mt.version;
  if (mc) $("v-mc").textContent = "MeshCore · " + mc.version;
  setChannel(location.hash.slice(1), false);
  window.addEventListener("hashchange", () => setChannel(location.hash.slice(1), false));
  // the page switch moved: show the other firmware for this radio (a theme change leaves the panel alone)
  document.addEventListener("hoptics:look", (e) => { if (e.detail === "fw") { pickFw = null; render(); } });
}).catch(() => { $("chan").replaceChildren(el("p", "sub", "The list didn't load. Reload the page.")); });
