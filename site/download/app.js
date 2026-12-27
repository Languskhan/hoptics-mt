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
const RELEASE = /^https:\/\/github\.com\/Languskhan\/[A-Za-z0-9._-]+\/releases\/tag\/[A-Za-z0-9._+-]+$/;
const CHIPS = ["ESP32-S3", "ESP32-P4"];
const MANIFEST = /^\.\.\/firmware\/[a-z0-9-]+\/manifest\.json$/;
const SHA = /^[0-9a-f]{64}$/;
const MAX = 16 * 1024 * 1024;
const okFile = (f) => f && typeof f.url === "string" && (PINNED.test(f.url) || LOCAL.test(f.url)) && SHA.test(f.sha256) && !f.url.includes("..", 3);
// several files for one install (the P4 Console): each with its own place in flash and its own SHA-256
const okParts = (r) => CHIPS.includes(r.chip) && Array.isArray(r.parts) && r.parts.length > 0 && r.parts.length <= 6 &&
  r.parts.every((p) => okFile(p) && Number.isInteger(p.offset) && p.offset >= 0 && p.offset < MAX);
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
  { id: "crowpanel", name: 'CrowPanel 10.1"', full: 'Elecrow CrowPanel Advanced 10.1"', mk: "ELECROW", wide: true,
    specs: ['10.1" 1024×600 touch', "ESP32-P4", "Wi-Fi", "Plug-in LoRa module", "microSD"] },
  { id: "g2", tall: true, name: "Station G2", full: "B&Q Station G2", mk: "B&Q", specs: ['1.3" OLED', "Up to 1 W (4.5 W licensed)", "GPS and sensor port", "Hoptics web page"] },
  { id: "m7", tall: true, name: "ThinkNode M7", full: "Elecrow ThinkNode M7", mk: "ELECROW", thumb: true, specs: ["No screen", "PoE / Ethernet", "Hoptics web dashboard"] },
  { id: "cardputer-zero", wide: true, name: "Cardputer Zero", full: "M5Stack Cardputer Zero", mk: "M5STACK",
    specs: ['1.9" screen', "Keyboard", "Linux (Pi CM0)", "HDMI and USB", "Cap LoRa-1262 with GNSS", "Camera"] },
  { id: "rc32", tall: true, name: "RadioCore RC32", full: "Heltec RadioCore RC32", mk: "HELTEC", thumb: true,
    specs: ["ESP32-S3, 8 MB PSRAM", '1.08" screen or none', "USB-C power", "Hoptics web dashboard", "Switch roles over Wi-Fi"] },
];
const RADIO_IDS = new Set(RADIOS.map((r) => r.id));
// the Try page's demo of each radio, per firmware (../try/devices.js)
const TRY = { mc: { tdeck: "mc-tdeck", m9: "mc-m9", v4kit: "mc-v4kit", v4r8kit: "mc-v4r8kit", v4: "mc-v4bare", v4r8: "mc-v4r8bare", g2: "mc-g2", m7: "mc-m7", rc32: "mc-rc32", crowpanel: "p4-crowpanel" },
  mt: { tdeck: "mt-tdeck", m9: "mt-m9", v4kit: "mt-v4kit", v4r8kit: "mt-v4r8kit", g2: "mt-g2" } };
const pic = (r, small) => "../img/radios/" + (r.img || r.id) + (small && r.thumb ? "-thumb" : "") + ".svg";

// Which radio a build is for: its "radio" field if it has a known one, else worked out from its name (most specific first).
function radioOf(g) {
  if (typeof g.radio === "string" && RADIO_IDS.has(g.radio)) return g.radio;
  const n = String(g.name || "") + " " + String(g.id || "");
  if (/t-deck/i.test(n)) return "tdeck";
  if (/m9/i.test(n)) return "m9";
  if (/station[- ]?g2/i.test(n)) return "g2";
  if (/m7/i.test(n)) return "m7";
  if (/crowpanel/i.test(n)) return "crowpanel";
  if (/cardputer/i.test(n)) return "cardputer-zero";
  if (/rc32|radiocore/i.test(n)) return "rc32";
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
    if (r.soon && !list.length) tags.append(el("span", "t-soon", "SOON"));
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
  const tryId = TRY[g.platform === "meshtastic" ? "mt" : "mc"][r.id];
  if (tryId) { const a = el("a", "btn ghost trybtn", "Try it in your browser first"); a.href = "../try/#" + tryId; info.append(a); }
  if (g.note) info.append(el("div", "tipbox", g.note));
  if (RELEASE.test(g.release)) info.append(releaseNotes(g));
  const roles = (g.roles || []).filter((x) => x.manifest ? MANIFEST.test(x.manifest) : okFile(x.package) || okFile(x.factory) || okParts(x));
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

// what's in this release, as plain text, with a link to it on GitHub
function releaseNotes(g) {
  const d = el("details", "sums notes"), p = el("p", "desc");
  d.append(el("summary", null, "Release notes"));
  if (g.notes) d.append(el("p", "desc notetext", g.notes));
  p.append(link(g.release, "This release on GitHub"));
  d.append(p);
  return d;
}

const verLine = (g) => [g.version, g.commit ? g.commit.slice(0, 7) : "", g.date].filter(Boolean).join(" · ");

// Setup guides: how to install, what to do right after, and how updates work later, one per kind of firmware (each
// role names its own in channels.src.json as "guide"). Text only, put on the page with textContent.
const INSTALL = ["Use Chrome or Edge on a computer and a USB cable that carries data (some only charge).",
  "Press Install, then Connect and install, and pick the board's port. A first install erases the radio.",
  "If the board's port doesn't show up, unplug it, hold its BOOT button while plugging it back in, then try again.",
  "Wait for \"Installation complete\", then unplug and replug the board (or press RST) so it starts on the new build."];
// a node on a build from before Check for updates was added (before December 2026) does this once
const OLDER = "On a build from before December 2026 there is no Check for updates yet: download this board's .update.bin from this page once and install it with the web page's firmware Install button (or reinstall over USB). After that, Check for updates is there.";
const GUIDES = {
  "p4": { install: ["Check the board first: it must be V1.2 or V1.3, with the SX1262 LoRa module and its antenna fitted. Never transmit without the antenna.",
      "Use Chrome or Edge on a computer, and a USB-C cable that carries data, in the panel's UART0 USB-C port (the other USB-C port won't do).",
      "Press Install: the page checks every file. Then press Connect and install and pick the port, often named CH340.",
      "First time on Hoptics? Let it erase. Updating? Say no to erasing: your name, contacts, channels and settings stay.",
      "Wait for \"Installation complete\". The panel restarts on Hoptics."],
    after: ["Type a name for the node. Under it, press Choose preset and pick your mesh's radio preset (it starts on one that may not be yours). Then press Start.",
      "Settings > Wi-Fi and web dashboard > Choose network (2.4 GHz, WPA2 or WPA3). The dashboard's address and access code then show there.",
      "Radio > Advert announces you to the mesh. Nothing is sent before you do that.",
      "Reach (where your packets go): the Reach button on the Map or Radio page. It asks the server set on the Region page, and none is set for you: with none it shows only what this console heard. Reach on the web dashboard comes in 0.5.5, not released yet.",
      "Every feature is explained in the wiki, under CrowPanel 10.1\"."],
    update: ["On the panel: Settings > About > Updates > Check, then Download, then Install.",
      "Or upload hoptics_p4.bin on the web dashboard (Firmware update) and tap Install on the panel within 5 minutes.",
      "Leave it alone for the first two minutes after an update, while it checks itself. Restarting it in that time brings the old version back.",
      "Or install from this page over USB, and say no to erasing."] },
  "zero": { install: ["Put the Zero on Wi-Fi with the Cap LoRa-1262 fitted. Nothing else is needed: Hoptics brings its own MeshCore radio program for the cap.",
      "Open the Zero's terminal, or log in from your computer: ssh pi@<the Zero's address>.",
      "Paste the command above and press Enter. It downloads this build, checks its SHA-256 and installs it. Say yes when apt asks. If it says to reboot, run sudo reboot once.",
      "No Wi-Fi on the Zero? Press Download, copy the file over (on your computer: scp hoptics-zero.deb pi@<the Zero's address>:~), then on the Zero: sudo apt install --no-install-recommends ./hoptics-zero.deb",
      "Only one program can use the cap's radio: installing turns MeshZero (the stock Meshtastic service) off, and stops a MeshCoreRPI companion after copying its identity and contacts over."],
    after: ["Set your region first: More > Radio > Preset. A new radio sends no adverts by itself.",
      "Hoptics starts on the Zero's screen. fn + F, X, Z, C are the arrows, OK selects, ESC goes back, fn + 1 to 6 open the tabs.",
      "ctrl + E opens Reach (where your packets go) and ctrl + G the Chasqui team.",
      "Meshtastic radio on USB, TV dashboard, the MeshCore app on Wi-Fi: see the Cardputer Zero guide in the wiki.",
      "TV dashboard on: ctrl + D, then OK, gives the TV to the Pi desktop and back.",
      "ctrl + Q goes to the home screen (Hoptics stays in its list of apps; the radio keeps running). To start on the home screen at boot: sudo hoptics-boot launcher (sudo hoptics-boot hoptics puts it back).",
      "To take Hoptics off and turn MeshZero back on: sudo apt remove hoptics-zero. The radio's identity and contacts are kept."],
    update: ["Press ctrl + U on the Zero: C checks for a newer build, I installs it after you confirm.",
      "Or run the command above again. Your settings, messages, map tiles, packet log and the radio's identity and contacts stay.",
      "Installed it before the package came out (0.15.7 or older)? ctrl + U still updates it. Run the command above once to move to the package; everything is kept."] },
  "mc-kit": { after: ["Set your region and your mesh's radio preset under More > Radio (the Sacramento / Foothills mesh, SMF, has its own preset).",
      "Pair the MeshCore app over Bluetooth with the PIN on the screen, or use the radio by itself.",
      "Web page: More > Connect > Web page turns it on and shows the address and PIN.",
      "Reach (where your packets go): More > Reach, or the Reach tab on the web page. It uses your live feed server; with none set it shows only what this radio heard."],
    update: ["Open the node's web page and sign in (More > Connect > Web page shows the address and PIN).",
      "Device > Firmware update: pick Stable or Testing and press Check for updates, then Install (or choose an .update.bin file yourself).",
      "Tap Install on the radio's screen within two minutes. It restarts on the new build; sign in again with the same PIN.",
      "Every update is checked first (size, SHA-256, this board's tag), and the radio goes back to the build before if the new one doesn't start properly.",
      OLDER,
      "No Wi-Fi? Install the new build from this page over USB, as for a first install."] },
  "mc-lite": { after: ["With a screen, the pages show on it: click the button for the next page, hold for that page's action.",
      "With no screen, the Bluetooth PIN for the MeshCore app is 123456.",
      "Wi-Fi goes in over USB: Set up this radio over USB above, the Wi-Fi box on the Testers page (it then links straight to the node's page with its PIN), or hx ssid / hx pass in a serial terminal. hx status shows the address and PINs.",
      "Internet feed (what the region's observers hear): tick Also turn on the internet feed and enter your region's CoreScope server when you set it up above, or do both on the web page under Device > Internet feed. Off by default: it uses more power.",
      "Name, radio preset (the Sacramento / Foothills mesh's SMF preset included) and path hash size: on the web page under Device > Node settings, or in the MeshCore app.",
      "Reach (where your packets go) is the Reach tab on the web page. It uses your internet feed server; with none set it shows only what this radio heard."],
    update: ["Open the node's web page and sign in (hx status over USB shows the address and PIN).",
      "Device > Firmware update: pick Stable or Testing and press Check for updates, then Install (or choose an .update.bin file yourself).",
      "When it has arrived and checked out, the LED blinks fast: double-click the button (USER, not RST) within two minutes to install. A hold turns it down; so does waiting. With a screen, the question shows there too.",
      "A slow blink is something else: the node is still joining Wi-Fi.",
      "It restarts on the new build; refresh the page and sign in again. If the new build doesn't start properly, the node goes back to the one before.",
      OLDER,
      "No Wi-Fi? Install the new build from this page over USB, as for a first install."] },
  "mc-lite-usb": { after: ["Plug it into the computer or phone that runs the MeshCore web app (app.meshcore.nz) and connect over USB. There is no Bluetooth in this build.",
      "With a screen, the pages show on it: click the button for the next page, hold for that page's action.",
      "Wi-Fi goes in over the same cable: Set up this radio over USB above, or the Wi-Fi box on the Testers page (it then links straight to the node's page with its PIN). Close the MeshCore app first, so only one program uses the port. hx status shows the address and PIN.",
      "Name, radio preset (the Sacramento / Foothills mesh's SMF preset included) and path hash size: on the web page under Device > Node settings, or in the MeshCore app."],
    update: ["Open the node's web page and sign in (hx status over USB shows the address and PIN).",
      "Device > Firmware update: pick Stable or Testing and press Check for updates, then Install. It only offers USB builds, so the node stays a USB companion.",
      "When it has arrived and checked out, the LED blinks fast: double-click the button (USER, not RST) within two minutes to install. A hold turns it down; so does waiting. With a screen, the question shows there too.",
      "It restarts on the new build; refresh the page and sign in again. If the new build doesn't start properly, the node goes back to the one before.",
      "No Wi-Fi? Install the new build from this page over USB, as for a first install."] },
  "dash-m7": { after: ["Plug in Ethernet (PoE powers it). With no Ethernet, hold the button 5 s for the setup hotspot and join it from a phone.",
      "Open http://<the node's address>/hoptics and set a new admin password before anything else.",
      "Reach tab (0.7.0 and later, admin only): set your region's CoreScope server for the regional map on the System tab first; with none set it shows only what this node heard."],
    update: ["Over the network: System > Updates > Check for updates installs the newest build in one click, or upload an .update.bin there.",
      "Builds are checked against their published SHA-256 and this board's own tag; a build that doesn't stay up is rolled back by itself. No button press needed: these nodes go on roofs and poles.",
      "System > Role switches it to another role over the network."] },
  "dash-rc32": { after: ["Leave it plugged in and use Set up this radio over USB above: name, Wi-Fi, admin password, radio preset (the Sacramento / Foothills mesh's SMF preset included) and path hash size in one go. When it has joined your Wi-Fi, its address shows there with a button to open the dashboard.",
      "Lost the address later? Plug it in and press Find its address.",
      "No computer? On its first start it also makes a Wi-Fi network called Hoptics-Setup-XXXX: join it from a phone and follow the setup page (http://192.168.4.1).",
      "Reach tab (0.7.0, admin only): set your region's CoreScope server for the regional map on the System tab first; with none set it shows only what this node heard."],
    update: ["Over Wi-Fi: System > Updates > Check for updates installs the newest build in one click, or upload an .update.bin there.",
      "Builds are checked against their published SHA-256 and the RC32's own tag; a build that doesn't stay up is rolled back by itself. No button press needed, so it can live out of reach.",
      "System > Role switches the RC32 to another role, the Hoptics-MC companion included, over Wi-Fi."] },
  "dash-v4": { after: ["On its first start it makes a Wi-Fi network called Hoptics-Setup-XXXX: join it from a phone and follow the setup page (if it doesn't open, go to http://192.168.4.1). Set your Wi-Fi and a new admin password.",
      "Then open http://<the node's address>/hoptics on your own network; with the 0.96\" screen fitted, the address shows on it.",
      "Change the radio to your mesh's settings and the name on the dashboard."],
    update: ["Over Wi-Fi: System > Updates > Check for updates installs the newest build in one click, or upload an .update.bin there.",
      "Builds are checked against their published SHA-256 and this board's own tag; a build that doesn't stay up is rolled back by itself. No button press needed, so it can live out of reach.",
      "System > Role switches it to another role, the Hoptics-MC Lite companion included, over Wi-Fi."] },
  "dash-g2": { after: ["To install, put the G2 in download mode if its port doesn't show up: hold Firmware Download, tap Restart, let go.",
      "Leave it plugged in and use Set up this radio over USB above: name, Wi-Fi, admin password, radio preset and path hash size in one go; its address then shows there. Or join the MeshCore-Setup-XXXX Wi-Fi it makes from a phone (http://192.168.4.1).",
      "Then open http://<the node's address>/hoptics on your own network; the address shows on the G2's screen.",
      "Set the name, location and radio for your mesh on the dashboard. System > Transmit power shows what each setting puts out (B&Q's measured table) and asks before going over the licence-free limit; 19 is the most the amplifier takes.",
      "Power it from a 15 V USB-C PD charger (20 W or more, C-to-C cable) or 9-19 V DC: red, green and blue lit means the amplifier is on. Never transmit without the antenna.",
      "Reach tab (0.7.0, admin only): set your region's CoreScope server for the regional map on the System tab first; with none set it shows only what this node heard."],
    update: ["Over Wi-Fi: System > Updates > Check for updates installs the newest build in one click, or upload an .update.bin there.",
      "Builds are checked against their published SHA-256 and the G2's own tag; a build that doesn't stay up is rolled back by itself. No button press needed, so it can live on the mast.",
      "System > Role switches the G2 to another role, the Hoptics-MC companion included, over Wi-Fi."] },
  "observer": { after: ["On its first start it makes a Wi-Fi network called MeshCore-Setup-XXXX: join it from a phone and follow the setup page to add your Wi-Fi, MQTT servers and a new admin password."],
    update: ["Install a new build from this page over USB."] },
  "stock-node": { after: ["Set it up over USB with MeshCore's config tool (config.meshcore.dev), or from the MeshCore app's remote admin once it is on the air.",
      "The admin password starts as \"password\": change it before the node goes up."],
    update: ["Over USB from this page. Or over Wi-Fi with MeshCore's own update: send start ota (USB or the app's remote admin), join the Wi-Fi network the node makes, and open the page it names."] },
  "usb-only": { after: ["Plug it into the computer or phone that uses it: the MeshCore web app (app.meshcore.nz), a serial terminal, or the program it serves."],
    update: ["This build has no Wi-Fi: install new builds from this page over USB."] },
  "ble-companion": { after: ["Pair the MeshCore app over Bluetooth with the PIN shown in the app's instructions (123456 on boards with no screen)."],
    update: ["Install new builds from this page over USB."] },
  "eth-companion": { after: ["Plug in Ethernet, then connect the MeshCore app to the node's address on port 5000."],
    update: ["Install new builds from this page over USB."] },
  "mt": { after: ["The radio starts on its own setup screens: pick your region and preset.",
      "Pair the Meshtastic app over Bluetooth with the PIN on the screen. Settings > Connect turns on the web page."],
    update: ["Open the radio's web page over https:// and sign in with the PIN (Settings > Connect > Web page).",
      "Settings > Firmware update - over Wi-Fi: press Check for updates, then Install (or choose an .update.bin file yourself).",
      "Tap Install on the radio's screen within two minutes. It restarts on the new build; sign in again with the same PIN.",
      "Updates are checked first (size, SHA-256, this radio's tag), and the radio goes back to the build before if the new one doesn't start properly.",
      "The first update over Wi-Fi replaces Meshtastic's own update loader, so the Meshtastic app's firmware update stops working on that radio. Updates from the web page and installs from this page keep working, and a USB install from this page puts the loader back.",
      "On a build from before December 2026, or with no Wi-Fi: install the new build from this page over USB."] },
};
// builds the page can set up over USB right after installing (setup.js): their serial command set
const SETUP = { "dash-rc32": "cli", "dash-g2": "cli", "dash-m7": "cli", "observer": "cli", "mc-lite": "hx", "mc-lite-usb": "hx" };
function guideBox(id) {
  const g = GUIDES[id];
  const d = el("details", "guide"); d.open = true;
  d.append(el("summary", null, "How to install and update"));
  const part = (title, lines) => { d.append(el("p", "desc gh", title)); const ol = el("ol", "try"); for (const t of lines) ol.append(el("li", null, t)); d.append(ol); };
  part("First-time install", g && g.install ? g.install.concat(g.after) : g ? INSTALL.concat(g.after) : INSTALL);
  if (g) part("Updating", g.update);
  return d;
}

// bmorcelli's Launcher keeps several firmwares on one radio: the file made for it, and how to put it on. How the file
// gets onto the card differs: the M9's USB port can't show the card to a computer.
const TO_CARD = {
  tdeck: "Put it on the microSD card: in Launcher choose USB and the card opens on your computer like a USB stick (or use a card reader). Copy the file over, then eject it.",
  m9: "Put it on the SD card over Wi-Fi: in Launcher choose WUI, then my Network. Open the address it shows on your computer, sign in (admin / launcher unless you changed it), and drop the file on the list.",
};
function launcherBox(g, r) {
  const d = el("section", "launcher"), msg = el("p", "msg mono");
  d.append(el("h4", null, "Using Launcher?"), el("p", "desc", "Launcher keeps several firmwares on one radio, so Hoptics can sit next to another one. It needs its own file."));
  const get = el("button", "btn ghost", "Download the Launcher file"); get.type = "button";
  get.onclick = () => saveChecked(get, r.launcher, msg);
  const acts = el("div", "acts"); acts.append(get);
  const first = el("li", null, "No Launcher on the radio yet? Back up first, because this erases the radio. Then install it from ");
  first.append(link("https://bmorcelli.github.io/Launcher/webflasher.html", "Launcher's web flasher"), ".");
  const ol = el("ol", "try");
  ol.append(first);
  for (const t of ["Press Download the Launcher file above. The page checks it before saving it.",
    TO_CARD[radioOf(g)] || "Copy it to the radio's FAT32 microSD card.",
    "In Launcher choose SD, pick the file, then Install. Hoptics starts fresh, so set your region first.",
    "For a newer version later, do the same but choose Update instead of Install. Your settings stay. Updates come this way, not from the radio's web page."]) ol.append(el("li", null, t));
  d.append(acts, msg, el("p", "desc gh", "How to use it"), ol, el("p", "desc", "Don't flash this file over USB: it goes in from Launcher."));
  return d;
}

function link(href, text) { const a = el("a", null, text); a.href = href; return a; }

function roleBody(box, g, r) {
  box.replaceChildren();
  if (r.note) box.append(el("p", "desc", r.note));
  if (r.status) box.append(el("p", "status", r.status));
  if (r.try && r.try.length) {
    box.append(el("p", "desc", "Things to try:"));
    const ul = el("ul", "try"); for (const t of r.try) ul.append(el("li", null, t)); box.append(ul);
  }
  // installing over Launcher replaces its partition table, and the saved data in Launcher's own partition is lost
  if (okFile(r.launcher)) box.append(el("p", "status", "Installed through Launcher? Don't use Install: it removes Launcher and starts the radio clean (new identity, no contacts, chats or settings). Update from Launcher instead, with the Launcher file below."));
  const acts = el("div", "acts"), msg = el("p", "msg mono");
  const files = okParts(r) ? r.parts : okFile(r.factory) ? [{ ...r.factory, offset: 0 }] : [];
  if (okFile(r.package)) { packageBody(box, g, r, acts, msg); return; }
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
        const parts = [];
        for (const f of files) {
          const buf = await fetchChecked(f, (t) => { msg.textContent = t; });
          const fw = URL.createObjectURL(new Blob([buf], { type: "application/octet-stream" }));
          blobs.add(fw); parts.push({ path: fw, offset: f.offset });
        }
        const man = { name: (g.project || "Hoptics") + ": " + (g.name || "") + ", " + r.name, version: g.version || (g.commit || "").slice(0, 7),
          new_install_prompt_erase: true, new_install_improv_wait_time: 0, builds: [{ chipFamily: okParts(r) ? r.chip : "ESP32-S3", parts }] };
        const mu = URL.createObjectURL(new Blob([JSON.stringify(man)], { type: "application/json" }));
        blobs.add(mu);
        msg.textContent = (files.length > 1 ? "✓ Checked: every file matches its SHA-256." : "✓ Checked: the file matches its SHA-256.") + (canFlash ? " Plug the node in and press Connect and install." : "");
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
  const sk = SETUP[r.guide];
  if (sk && canFlash && window.hopticsSetupBox) box.append(window.hopticsSetupBox(sk, r.guide === "dash-m7"));
  if (okFile(r.launcher)) box.append(launcherBox(g, r));
  box.append(guideBox(r.guide));
  const dl = el("p", "dl");
  if (okFile(r.factory)) dl.append(link(r.factory.url, "Full file (.factory.bin)"));
  if (okFile(r.update)) dl.append(okFile(r.factory) ? "  ·  " : "", link(r.update.url, "Update file (" + (okParts(r) ? fileName(r.update) : ".update.bin") + ")"));
  if (okFile(r.launcher)) dl.append(document.createTextNode("  ·  "), link(r.launcher.url, "Launcher file (.launcher.bin)"));
  box.append(dl);
  if (okParts(r)) {
    const d = el("details", "sums"); d.open = true;
    d.append(el("summary", null, "SHA-256"));
    for (const f of r.parts) d.append(el("code", null, f.sha256 + "  " + fileName(f) + " @ 0x" + f.offset.toString(16)));
    box.append(d);
  }
  if (okFile(r.factory)) {
    const d = el("details", "sums"), s = el("summary", null, "SHA-256");
    d.append(s, el("code", null, "full    " + r.factory.sha256));
    if (okFile(r.update)) d.append(el("code", null, "update  " + r.update.sha256));
    if (okFile(r.launcher)) d.append(el("code", null, "launcher " + r.launcher.sha256));
    box.append(d);
  }
}

const fileName = (f) => f.url.slice(f.url.lastIndexOf("/") + 1);

// download a file, check its SHA-256, and only then save it
async function saveChecked(btn, f, msg) {
  btn.disabled = true;
  msg.className = "msg mono";
  try {
    const buf = await fetchChecked(f, (t) => { msg.textContent = t; });
    const u = URL.createObjectURL(new Blob([buf], { type: "application/octet-stream" }));
    blobs.add(u);
    const a = link(u, ""); a.download = fileName(f); a.click();
    msg.textContent = "✓ Checked: the file matches its SHA-256. Saved as " + fileName(f) + ".";
    msg.className = "msg mono ok";
  } catch (e) {
    msg.textContent = "Not downloaded: " + e.message;
    msg.className = "msg mono bad";
  }
  btn.disabled = false;
}

// the install command for a .deb: this exact build, held to its SHA-256 before apt sees it. Every part of it has passed
// the page's own checks (a pinned address, a hex hash, a plain file name), so nothing in the list can add to it.
function commandBox(cmd) {
  const d = el("section", "cmdbox"), code = el("code", null, cmd), say = el("span", "msg mono");
  code.tabIndex = 0;
  say.setAttribute("role", "status");
  const copy = el("button", "btn", "Copy the command"); copy.type = "button";
  copy.onclick = async () => {
    try { await navigator.clipboard.writeText(cmd); say.textContent = "✓ Copied. Paste it on the Zero."; say.className = "msg mono ok"; }
    catch (e) { getSelection().selectAllChildren(code); say.textContent = "Selected: copy it with ctrl + C."; say.className = "msg mono"; }
  };
  const acts = el("div", "acts"); acts.append(copy, say);
  d.append(el("p", "desc gh", "Install or update: run this on the Zero"), code, acts);
  return d;
}

// a Linux package (the Cardputer Zero): no USB install, the page downloads it, checks its SHA-256 and saves it
function packageBody(box, g, r, acts, msg) {
  const name = fileName(r.package);
  const get = el("button", "btn ghost", "Download " + name);
  get.type = "button";
  acts.append(get);
  get.onclick = () => saveChecked(get, r.package, msg);
  if (PINNED.test(r.package.url) && /^[a-z0-9-]+\.deb$/.test(name)) box.append(commandBox(
    "curl -fLO " + r.package.url + " && echo \"" + r.package.sha256 + "  " + name + "\" | sha256sum -c && sudo apt update && sudo apt install ./" + name));
  box.append(acts, msg, guideBox(r.guide));
  const d = el("details", "sums");
  d.append(el("summary", null, "SHA-256"), el("code", null, r.package.sha256 + "  " + name));
  box.append(d);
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
  const want = new URLSearchParams(location.search).get("radio");
  if (RADIO_IDS.has(want)) radio = want;
  setChannel(location.hash.slice(1), false);
  window.addEventListener("hashchange", () => setChannel(location.hash.slice(1), false));
  // the page switch moved: show the other firmware for this radio (a theme change leaves the panel alone)
  document.addEventListener("hoptics:look", (e) => { if (e.detail === "fw") { pickFw = null; render(); } });
}).catch(() => { $("chan").replaceChildren(el("p", "sub", "The list didn't load. Reload the page.")); });
