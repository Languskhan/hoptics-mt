// Hoptics Download page: "Set up this radio" over USB, right after installing. Name, Wi-Fi, admin password, radio and
// path hash size go down the cable as the firmware's own serial commands; then the page waits for the radio to join
// Wi-Fi and shows its address, so a board with no screen never has to be hunted for. Builds with no Wi-Fi (MeshCore's
// own repeater, room server and sensor) get the same box without the Wi-Fi part. Nothing typed here leaves this
// computer except over the USB cable, nothing is stored, and only the firmware's short replies are read: never shown
// raw. MIT licence.
"use strict";
(function () {
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const bytes = (s) => new TextEncoder().encode(s).length;
  const ctl = (s) => /[\x00-\x1f\x7f]/.test(s);

  // same list and sources as Hoptics-MC's on-screen presets (hoptics/ui/hx_ui.cpp)
  const PRESETS = [
    ["USA / Canada (recommended)", "910.525", "62.5", "7", "5"],
    ["USA: Sacramento / Foothills (SMF)", "909.875", "62.5", "9", "5"],
    ["USA: Southern California", "927.875", "62.5", "7", "5"],
    ["USA: Florida / Gulf Coast (CR 8)", "910.525", "62.5", "7", "8"],
    ["USA: Philadelphia (500 kHz)", "919.500", "500", "10", "5"],
    ["USA off-grid 918", "918.000", "62.5", "7", "5"],
    ["EU / UK narrow", "869.618", "62.5", "8", "8"],
    ["Australia", "915.800", "250", "10", "5"],
    ["New Zealand (narrow)", "917.375", "62.5", "7", "5"],
  ];
  const BWS = ["7.8", "10.4", "15.6", "20.8", "31.25", "41.7", "62.5", "125", "250", "500"];

  // the radio's address from its own reply: a real private-looking IPv4 address, nothing else
  function ipOf(line) {
    const m = line.match(/\bIP: ((?:\d{1,3}\.){3}\d{1,3})\b/) || line.match(/^address (?:https:\/\/)?((?:\d{1,3}\.){3}\d{1,3})(?:[\s\/:]|$)/);
    if (!m) return "";
    const p = m[1].split(".").map(Number);
    if (p.some((n) => n > 255) || p[0] === 0 || p[0] === 127 || p[0] >= 224) return "";
    return m[1];
  }

  // one serial session: send a command, wait for the firmware's reply line
  async function session(port, kind) {
    const dec = new TextDecoderStream(), closed = port.readable.pipeTo(dec.writable).catch(() => {});
    const rd = dec.readable.getReader(), w = port.writable.getWriter(), enc = new TextEncoder();
    const got = []; let buf = "", dead = false;
    const isReply = kind === "hx" ? (l) => l.startsWith("hx:") : (l) => l.startsWith("->");
    const cut = kind === "hx" ? 3 : 2;
    (async () => {
      try {
        for (;;) {
          const { value, done } = await rd.read(); if (done) break;
          buf += value; let i;
          // the firmware echoes what it's sent and ends that echo with \r only, so \r ends a line too
          while ((i = buf.search(/[\r\n]/)) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (isReply(l)) got.push(l.slice(cut).trim().slice(0, 200)); }
          if (buf.length > 4096) buf = "";
        }
      } catch (e) {} dead = true;
    })();
    return {
      got, get dead() { return dead; },
      async send(cmd, ms) { const n = got.length; await w.write(enc.encode(cmd + "\r")); for (let t = 0; t < ms && got.length === n && !dead; t += 100) await sleep(100); return got.length > n ? got[got.length - 1] : null; },
      async close() { try { await rd.cancel(); } catch (e) {} await closed; try { w.releaseLock(); } catch (e) {} },
    };
  }

  // kind: "cli" (MeshCore repeater / observer / room builds with Wi-Fi: the dashboards), "stock" (the same commands on a
  // build with no Wi-Fi: MeshCore's own repeater, room server and sensor) or "hx" (Hoptics-MC companions: Lite and kits)
  window.hopticsSetupBox = function (kind, wifiOptional) {
    const d = el("details", "setup"); d.open = true;
    d.append(el("summary", null, "Set up this radio over USB"));
    const cli = kind !== "hx", wifi = kind !== "stock";
    d.append(el("p", "desc", kind === "hx"
      ? "After \"Installation complete\", close the installer, leave the radio plugged in and press Set up. The Wi-Fi name and password go down the cable only. When it has joined, its address and PIN show here."
      : kind === "stock"
      ? "After \"Installation complete\", close the installer, leave the radio plugged in, fill this in and press Set up. Everything goes down the cable only, nothing is kept by this page. This build has no Wi-Fi: it restarts on the new settings, ready to go up."
      : "After \"Installation complete\", close the installer, leave the radio plugged in, fill this in and press Set up. Everything goes down the cable only, nothing is kept by this page. When the radio has joined your Wi-Fi, its address shows here."));
    const f = el("div", "wf");
    const field = (label, input) => { const l = el("label", null, label); l.append(input); f.append(l); return input; };
    const inp = (type, max, ph) => { const i = el("input"); i.type = type; i.maxLength = max; i.autocomplete = "off"; i.spellcheck = false; if (ph) i.placeholder = ph; return i; };
    const name = cli ? field("Node name", inp("text", 31, "e.g. Ridge Repeater")) : null;
    const ssid = wifi ? field("Wi-Fi name" + (wifiOptional ? " (leave empty for Ethernet only)" : ""), inp("text", 31)) : null;
    const wpass = wifi ? field("Wi-Fi password", inp("password", 63, "empty for an open network")) : null;
    // Lite: the radio's own connection to the region's live feed (observers), like a kit's More > Connect > Live feed
    let feed = null, feedSrv = null;
    if (kind === "hx") {
      feed = el("input"); feed.type = "checkbox";
      const l = el("label", "check"); l.append(feed, document.createTextNode(" Also turn on the internet feed (see what the region's observers hear; uses more power)"));
      f.append(l);
      feedSrv = field("Your region's CoreScope server", inp("text", 95, "e.g. scope.sacmesh.org"));
      const row = feedSrv.parentNode; row.hidden = true; feed.onchange = () => { row.hidden = !feed.checked; };
    }
    const admin = cli ? field("New admin password (up to 15)", inp("password", 15)) : null;
    // a room server's (or repeater's) guest password: the factory one is "hello" on every board, so offer to change it here
    const guest = cli ? field("Room / guest password (optional, up to 15)", inp("password", 15, "leave empty to keep")) : null;
    let preset = null, cust = null, hash = null, iata = null;
    if (cli) {
      preset = el("select");
      preset.append(new Option("Keep what it has", "keep"));
      PRESETS.forEach((p, i) => preset.append(new Option(p[0] + " — " + p[1] + " MHz, BW" + p[2] + ", SF" + p[3] + ", CR" + p[4], String(i))));
      preset.append(new Option("Custom settings…", "custom"));
      field("Radio preset", preset);
      cust = el("div", "wf"); cust.hidden = true;
      const cf = (label, e) => { const l = el("label", null, label); l.append(e); cust.append(l); return e; };
      const sel = (opts, def) => { const s = el("select"); opts.forEach((o) => s.append(new Option(o, o))); s.value = def; return s; };
      cust.freq = cf("Frequency (MHz)", inp("number", 10)); cust.freq.step = "0.001"; cust.freq.min = "150"; cust.freq.max = "2500";
      cust.bw = cf("Bandwidth (kHz)", sel(BWS, "62.5"));
      cust.sf = cf("Spreading factor", sel(["5", "6", "7", "8", "9", "10", "11", "12"], "7"));
      cust.cr = cf("Coding rate", sel(["5", "6", "7", "8"], "5"));
      preset.onchange = () => { cust.hidden = preset.value !== "custom"; };
      hash = el("select");
      [["Keep what it has", "keep"], ["1 byte", "0"], ["2 bytes (SMF)", "1"], ["3 bytes", "2"]].forEach((o) => hash.append(new Option(o[0], o[1])));
      field("Path hash size", hash);
      if (wifi) { // only the observers upload to MQTT
        iata = field("MQTT region code (airport, e.g. SMF)", inp("text", 3, "3 letters, empty to keep"));
        iata.autocapitalize = "characters";
      }
    }
    d.append(f); if (cust) d.append(cust);
    const acts = el("div", "acts"), go = el("button", "btn", "Set up"), find = el("button", "btn ghost", "Find its address");
    go.type = find.type = "button"; acts.append(go); if (wifi) acts.append(find); // nothing to find with no Wi-Fi
    const out = el("p", "msg mono"), link = el("p", "acts"); link.hidden = true;
    d.append(acts, out, link);
    const say = (t, cls) => { out.textContent = t; out.className = "msg mono" + (cls ? " " + cls : ""); };

    function showAddr(ip, pin) {
      const url = kind === "hx" ? "https://" + ip : "http://" + ip + "/hoptics";
      const a = el("a", "btn", kind === "hx" ? "Open the node's page" : "Open the dashboard"); a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer";
      link.replaceChildren(a, el("span", "mono", url + (pin ? "  ·  PIN " + pin : "")));
      link.hidden = false;
      say("✓ On Wi-Fi at " + ip + ". Write the address down, or come back here and press Find its address any time.", "ok");
    }

    // what to send, checked first: every value fits the firmware's buffers and carries no line breaks
    function plan() {
      const c = [];
      if (name && name.value) { if (ctl(name.value) || bytes(name.value) > 31 || name.value.trim() !== name.value) throw new Error("The name is up to 31 characters, with no spaces at the start or end."); c.push(["set name " + name.value, "Name"]); }
      const s = ssid ? ssid.value : "", p = wpass ? wpass.value : "";
      if (!wifi) ;
      else if (s) {
        if (ctl(s) || bytes(s) > 31) throw new Error("The Wi-Fi name is up to 31 characters.");
        if (ctl(p) || (p && (bytes(p) < 8 || bytes(p) > 63))) throw new Error("A Wi-Fi password is 8 to 63 characters (empty for an open network).");
      } else if (!wifiOptional) throw new Error("Enter your Wi-Fi name: the radio needs it to show its page.");
      if (kind === "hx") {
        c.push(["hx tz " + String(-new Date().getTimezoneOffset()), "Clock"], ["hx ssid " + s, "Wi-Fi name"], ["hx pass" + (p ? " " + p : ""), "Wi-Fi password", true], ["hx web on", "Web page"]);
        if (feed.checked) { // last: older builds don't know it. The radio has no server of its own, so it is set first
          const u = feedSrv.value.trim();
          if (!/^[\x21-\x7e]{1,95}$/.test(u)) throw new Error("Enter your region's CoreScope server for the internet feed (Sacramento Valley: scope.sacmesh.org), or untick it.");
          c.push(["hx feed server " + u, "Feed server", false, true], ["hx feed on", "Internet feed", false, true]);
        }
        return c;
      }
      const a = admin.value;
      if (!a) throw new Error("Set a new admin password: it guards the dashboard and remote admin.");
      if (ctl(a) || bytes(a) > 15 || a === "password" || a.trim() !== a) throw new Error("The admin password is 1 to 15 characters, no spaces at the ends, and can't be \"password\".");
      let r = null;
      if (preset.value === "custom") {
        const fr = Number(cust.freq.value);
        if (!(fr >= 150 && fr <= 2500)) throw new Error("Custom frequency: 150 to 2500 MHz.");
        r = [fr.toFixed(3), cust.bw.value, cust.sf.value, cust.cr.value];
      } else if (preset.value !== "keep") r = PRESETS[+preset.value].slice(1);
      if (r) c.push(["set radio " + r.join(","), "Radio"]);
      if (hash.value !== "keep") c.push(["set path.hash.mode " + hash.value, "Path hash size"]);
      // the observer's MQTT servers wait until the node has a region code (letters and digits only, like the firmware checks)
      const code = iata ? iata.value.trim().toUpperCase() : "";
      if (code) { if (!/^[A-Z0-9]{3}$/.test(code)) throw new Error("The region code is 3 letters or digits, like SMF."); c.push(["set mqtt.iata " + code, "MQTT region code"]); }
      // the ones the radio might turn down go first, the passwords last
      if (s) c.push(["set wifi.ssid " + s, "Wi-Fi name"], ["set wifi.pwd " + p, "Wi-Fi password", true]);
      const gp = guest.value;
      if (gp) {
        if (ctl(gp) || bytes(gp) > 15 || gp.trim() !== gp || gp === "hello") throw new Error("The room password is 1 to 15 characters, no spaces at the ends, and can't be the factory \"hello\".");
        if (gp === a) throw new Error("Use a different room password from the admin password: everyone in the room will know it.");
        c.push(["set guest.password " + gp, "Room password", true]);
      }
      c.push(["password " + a, "Admin password", true]);
      return c;
    }

    async function openPort() {
      if (!("serial" in navigator)) { say("This needs Chrome or Edge on a computer.", "bad"); return null; }
      try { const p = await navigator.serial.requestPort(); await p.open({ baudRate: 115200 }); return p; }
      catch (e) { say("No port chosen, or it's still in use: close the installer window and any serial tool, then try again.", "bad"); return null; }
    }
    async function wake(s) { // it may still be starting
      const probe = kind === "hx" ? "hx help" : "get name";
      for (let i = 0; i < (kind === "hx" ? 20 : 10); i++) if (await s.send(probe, 1500)) return true; // a touch screen takes longer to start
      return false;
    }
    // ask for the address until it has one (or give up after about a minute)
    async function waitAddr(s, tries) {
      for (let t = 0; t < tries && !s.dead; t++) {
        if (kind === "hx") {
          s.got.length = 0; await s.send("hx status", 2500); await sleep(400);
          let ip = "", pin = "";
          for (const l of s.got) { ip = ipOf(l) || ip; const m = l.match(/^web pin (\d{6})$/); if (m) pin = m[1]; }
          if (ip) { showAddr(ip, pin); return true; }
        } else {
          const r = await s.send("get link.status", 2500), ip = r ? ipOf(r) : "";
          if (ip) { showAddr(ip); return true; }
        }
        await sleep(2500);
      }
      return false;
    }

    let busy = false;
    const run = async (doSetup) => {
      if (busy) return; busy = true; link.hidden = true;
      let cmds = [];
      if (doSetup) { try { cmds = plan(); } catch (e) { say(e.message, "bad"); busy = false; return; } }
      if (wpass) wpass.value = ""; if (admin) admin.value = ""; if (guest) guest.value = ""; // typed once, sent once, never kept
      let port = await openPort(); if (!port) { busy = false; return; }
      let s = await session(port, kind);
      try {
        say("Talking to the radio…");
        if (!(await wake(s))) { say("The radio didn't answer. Is this build from this page installed, and the installer window closed?", "bad"); return; }
        if (doSetup) {
          let old = false;
          for (const [cmd, what, secret, optional] of cmds) {
            say(what + "…");
            const r = await s.send(cmd, 3000);
            if (secret) s.got.length = 0; // a password's echo-back reply is never kept
            if (optional && r && /no such command/i.test(r)) { old = true; continue; } // a build from before the feed switch
            if (r === null || /^(error|err\b|unknown)/i.test(r)) { say(what + ": the radio said no" + (secret || r === null ? "." : " (" + r + ").") + " Nothing after this was sent.", "bad"); return; }
          }
          if (kind === "hx") {
            say("Saved. Waiting for it to join Wi-Fi…");
            if (!(await waitAddr(s, 25))) say("Saved, but it hasn't joined Wi-Fi yet. Check the name and password, then press Find its address.", "bad");
            else if (old) say(out.textContent + " The internet feed needs a newer build: install the latest from this page, then press Set up again with the box ticked.", "bad");
            return;
          }
          say("Saved. Restarting the radio…");
          await s.send("reboot", 800); await s.close(); try { await port.close(); } catch (e) {}
          // the board drops off USB while it restarts; the same port comes back
          let back = false;
          for (let i = 0; i < 30 && !back; i++) { await sleep(1000); try { await port.open({ baudRate: 115200 }); back = true; } catch (e) {} }
          if (!wifi) { // no Wi-Fi, no address to wait for: just check it came back up
            if (!back) { port = null; say("✓ Saved. It's restarting on the new settings.", "ok"); return; }
            s = await session(port, kind);
            if (await wake(s)) say("✓ Saved and restarted on the new settings. It's ready to go up.", "ok");
            else say("Saved and restarted, but it hasn't answered on USB yet. Give it a minute, then unplug it and plug it back in.", "bad");
            return;
          }
          if (!back) { port = null; say("Saved and restarted. Press Find its address in a moment to see where it is.", "ok"); return; }
          s = await session(port, kind);
          say("Restarted. Waiting for it to join Wi-Fi…");
          if (!(await wake(s))) { say("Saved and restarted. Press Find its address in a moment to see where it is.", "ok"); return; }
        } else say("Looking for its address…");
        if (!(await waitAddr(s, doSetup ? 25 : 3))) say((ssid && ssid.value) || doSetup ? "It hasn't joined Wi-Fi yet. Check the Wi-Fi name and password, or try Find its address again in a minute." : "It isn't on a network yet: fill in the Wi-Fi above and press Set up.", "bad");
      } finally {
        await s.close(); if (port) { try { await port.close(); } catch (e) {} }
        busy = false;
      }
    };
    go.onclick = () => run(true);
    find.onclick = () => run(false);
    return d;
  };
})();
