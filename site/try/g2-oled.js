// The Station G2's small screen (128x64, one colour) and its buttons, for the Try page. There is no screen in the G2's
// demo module, so this draws the same pages with the same letters, places and rules as the firmware:
//   mt: Hoptics MT Lite 0.4.1, patches/firmware.patch (HopticsOled.cpp) inside Meshtastic 2.8.3's screen code
//   mc: the Hoptics dashboard roles, MeshCore's ObserverUITask.cpp as hoptics-mc builds it (m7/OBSERVER_PIN)
// The names and numbers are the web page demos'. GPL-3.0, as the screen code it follows.
"use strict";
(() => {
  // the drawing's controls (viewBox units): x, y, w, h, key, label. The third icon, the disk, is the Firmware Download
  // button: it only does something together with Restart (it waits for a computer), so it is not one here
  window.HX_G2_KEYS = [[229, 271, 35, 36, "prog", "Program button (hold for a long press)"], [229, 399, 35, 36, "restart", "Restart button"]];

  const W = 128, H = 64, DOT = 6; // each dot of the screen is DOT x DOT on the canvas, to stay sharp
  const F = window.HX_G2_FONT;
  const hex = (s) => s.match(/../g).map((v) => parseInt(v, 16));

  // ---- drawing, as the OLED library does it (dots that are on are 1; ink 0 rubs out)
  const px = new Uint8Array(W * H);
  let ink = 1, font = F.a10;
  const dot = (x, y) => { if (x >= 0 && x < W && y >= 0 && y < H) px[y * W + x] = ink; };
  const fill = (x, y, w, h) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) dot(i, j); };
  const rect = (x, y, w, h) => { fill(x, y, w, 1); fill(x, y + h - 1, w, 1); fill(x, y, 1, h); fill(x + w - 1, y, 1, h); };
  const width = (s) => [...s].reduce((n, c) => n + font.g[c][0], 0);
  function text(x, y, s) {
    const rows = Math.ceil(font.h / 8);
    for (const c of s) {
      const [w, g] = font.g[c];
      if (g) hex(g).forEach((v, i) => {
        const top = y + (i % rows) * 8;
        if (top < 0) return; // the library leaves out the 8 dots that start above the screen (the title of a long menu)
        for (let b = 0; b < 8; b++) if (v >> b & 1) dot(x + Math.floor(i / rows), top + b);
      });
      x += w;
    }
  }
  function bits(x, y, w, rows, msb) { // a picture, one byte for each 8 dots of a row
    const n = Math.ceil(w / 8);
    rows.forEach((v, i) => { for (let b = 0; b < 8; b++) if (v >> (msb ? 7 - b : b) & 1 && (i % n) * 8 + b < w) dot(x + (i % n) * 8 + b, y + Math.floor(i / n)); });
  }
  function circle(cx, cy, r, full) {
    let x = 0, y = r, d = 1 - r;
    do {
      d += d < 0 ? x++ * 2 + 3 : x++ * 2 - y-- * 2 + 5;
      for (const [a, b] of [[x, y], [y, x]]) for (const s of [-1, 1]) {
        if (full) fill(cx - a, cy + s * b, 2 * a, 1);
        else { dot(cx + a, cy + s * b); dot(cx - a, cy + s * b); }
      }
    } while (x < y);
    if (full) fill(cx - r, cy, 2 * r, 1);
    else for (const s of [-r, r]) { dot(cx + s, cy); dot(cx, cy + s); }
  }

  const now = () => performance.now();

  // ==== Hoptics MT Lite
  const USB = [0, 0xfc, 0xf0, 0xfc, 0x88, 0xff, 0x86, 0xfe, 0x85, 0xfe, 0x89, 0xff, 0xf1, 0xfc, 0, 0xfc];
  const ICONS = [ // home, radio, web, heard, system, then Meshtastic's own: messages, nodes, node list
    [0x18, 0x3c, 0x7e, 0xff, 0xc3, 0xdb, 0xdb, 0xff], [0x0f, 0x10, 0x27, 0x48, 0x93, 0xa4, 0xa8, 0xa9],
    [0, 0x18, 0x3c, 0x7e, 0xdb, 0x18, 0x18, 0], [0, 0x80, 0xa0, 0xa0, 0xa8, 0xa8, 0xaa, 0xff],
    [0x24, 0x3c, 0xc3, 0x5a, 0x5a, 0xc3, 0x3c, 0x24], [0xff, 0x81, 0xc3, 0xa5, 0x99, 0x81, 0x81, 0xff],
    [0xf9, 0, 0xf9, 0, 0xf9, 0, 0xf9, 0], [0x10, 0x10, 0x38, 0x38, 0x7c, 0x6c, 0xc6, 0x82]];
  const MENUS = [
    ["Home Action", "Back", "Sleep Screen", "Send Position"],
    ["LoRa Actions", "Back", "Device Role", "Radio Preset", "Frequency Slot", "LoRa Region", "Transmit Enabled"],
    ["WiFi Menu", "Back", "WiFi Toggle"],
    null, // Heard lately has no menu
    ["System Action", "Back", "Notifications", "Display Options", "Bluetooth Toggle", "WiFi Toggle", "Reboot/Shutdown"]];
  const HEARD = [["HOME", "Home Base", "11.0dB", 12], ["RDGE", "Ridge Repeater", "9.5dB", 40], ["FLSM", "Lake Node", "4.2dB", 95], ["AUBN", "Ridge East", "1 hop", 300]];
  const LINE = [0, 12, 20, 28, 36]; // where the text lines of a page start

  function mt(say) {
    const ON = 600000, BOOT = 5000, WIFI = 8000; // screen on for 10 minutes; the start picture; when Wi-Fi joins (about)
    let t0, fresh, woke, page, nav, menu, sel, banner, bannerEnd, on, off, dead, joined;
    const shown = now();
    function boot(first, byButton) {
      t0 = now() - (first ? 11520000 : 0); // the demo's radio has been on for a few hours
      fresh = !first; woke = !!byButton; joined = !!first;
      page = 0; nav = 0; menu = null; banner = null; dead = 0; on = true; off = now() + ON;
    }
    boot(true);
    const show = (lines, ms) => { menu = null; banner = lines; bannerEnd = ms ? now() + ms : 0; };
    const age = (s) => (s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h`);
    const row = (i, s) => text(0, LINE[i], s);
    const right = (i, s) => text(W - width(s), LINE[i], s);
    const bar = (x, y, pct) => { rect(x, y, 24, 6); fill(x + 1, y + 1, Math.floor(22 * pct / 100 + 0.5), 4); };

    function header(title) {
      // the title bar: a filled bar with rounded corners, dark letters, the plug (no battery) and the time
      fill(2, 1, W - 4, 12); fill(0, 3, 2, 8); fill(W - 2, 3, 2, 8);
      for (const x of [3, W - 3]) for (const y of [3, 10]) circle(x, y, 2, true);
      ink = 0;
      text(Math.trunc((W - width(title)) / 2), 1, title);
      bits(2, 4, 10, USB);
      if (joined) {
        const d = new Date(), s = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
        text(W - 4 - width(s) + 3, 1, s);
      }
      ink = 1;
    }
    const PAGES = [
      () => {
        const up = Math.floor((now() - t0) / 1000), h = Math.floor(up / 3600), m = Math.floor(up / 60) % 60;
        const ch = fresh && up < 60 ? 0 : 14.6, tx = fresh ? 0 : 2.3; // both start again from nothing
        header("Hoptics MT");
        row(1, "DEMO  Hoptics Demo");
        row(2, "Nodes 10 online / 10");
        row(3, `Ch ${Math.round(ch)}%`); bar(38, LINE[3] + 4, ch);
        text(68, LINE[3], `Tx ${Math.round(tx)}%`); bar(100, LINE[3] + 4, tx);
        row(4, `Up ${up >= 86400 ? `${Math.floor(h / 24)}d ${h % 24}h` : h ? `${h}h ${m}m` : `${m}m ${up % 60}s`}`);
        right(4, "DC power");
      },
      () => { header("Radio & power"); row(1, "US  LongFast"); row(2, "906.875 MHz"); row(3, "TX 26.0 dBm  0.40 W"); row(4, "Chip 6/19  set"); },
      () => {
        header("Web page");
        if (!joined) { row(1, "Joining Demo-WiFi..."); row(2, "The address shows here"); row(3, "once it's on Wi-Fi."); return; }
        row(1, "192.168.1.57/hoptics");
        font = F.a16; text(0, LINE[2], "PIN 123456"); font = F.a10;
        row(4, "Wi-Fi -58 dBm  Demo-WiFi");
      },
      () => {
        header("Heard lately");
        HEARD.forEach(([id, name, sig, s], k) => {
          row(k + 1, `${id} ${name.slice(0, 12)}`);
          const r = `${sig} ${joined ? age(s + Math.floor((now() - shown) / 1000)) : "0s"}`, w = width(r);
          ink = 0; fill(W - w - 3, LINE[k + 1] + 1, w + 3, 11); ink = 1; // the end of a long name makes room
          right(k + 1, r);
        });
      },
      () => { header("System"); row(1, "RAM 92k free (low 61k)"); row(2, "PSRAM 6.1M free / 7.9M"); row(3, "Flash 6.2M free  47C"); row(4, "Hoptics 0.4.1  MT 2.8.3"); },
    ];
    function splash() {
      if (woke) { font = F.a16; text(64 - (width("Resuming...") >> 1), 26, "Resuming..."); font = F.a10; return; }
      circle(22, 30, 12); circle(22, 30, 5); circle(22, 30, 1, true);
      for (const [x, y, w, h] of [[22, 11, 1, 11], [22, 39, 1, 11], [3, 30, 11, 1], [31, 30, 11, 1]]) fill(x, y, w, h);
      font = F.a24; text(42, 14, "Hoptics"); font = F.a10;
      text(44, 40, "MT  Station G2");
      text(2, 0, "US");
      text(W - 2 - width("v0.4.1"), H - 13, "v0.4.1");
    }
    function navBar() { // the page icons, for 2 seconds after the page changed
      const x0 = 18, y = H - 9; // 8 icons of 8 dots, 4 apart
      ink = 0; fill(x0 - 1, y - 2, 94, 12); ink = 1; rect(x0 - 2, y - 2, 96, 14);
      ICONS.forEach((b, i) => {
        const x = x0 + i * 12;
        if (i === page) { fill(x - 2, y - 2, 12, 12); ink = 0; }
        bits(x, y, 8, b); ink = 1;
      });
      for (let k = 0; k < 7; k++) fill(x0 + 95, y + 1 + k, Math.max(1, 4 - Math.trunc(Math.abs(k - 3) * 4 / 3)), 1); // more to the right
      ink = 0; dot(x0 - 2, y - 2); dot(x0 + 93, y - 2); ink = 1;
    }
    function box() { // a menu (its title, then the choices) or a message
      const list = menu ? menu.slice(1) : [], head = menu ? [menu[0]] : banner;
      const lines = [...head, ...list], see = Math.min(lines.length, 6), room = see - head.length;
      let first = 0;
      if (menu && sel > 1 && list.length > room) first = sel > list.length - room ? list.length - room : sel - 1;
      const seen = [...head, ...list.slice(first, first + room).map((s, i) => (i + first === sel ? `>${s}<` : s))];
      const wide = Math.max(...head.map(width), ...list.map((s) => width(s) + width(">  <")));
      let w = 10 + wide, h = see * 10 + 4 + (see === 1 ? 3 : 0);
      const x = 64 - (w >> 1), y = 32 - (h >> 1);
      if (lines.length > see) w += 2;
      h += 1;
      ink = 0; fill(x - 1, y - 1, w + 2, h + 2); fill(x, y - 2, w, 1); fill(x, y + h + 1, w, 1); fill(x - 2, y, 1, h); fill(x + w + 1, y, 1, h);
      ink = 1; rect(x, y, w, h);
      ink = 0; for (const i of [x, x + w - 1]) for (const j of [y, y + h - 1]) dot(i, j);
      ink = 1;
      let ly = y + 2;
      seen.forEach((s, i) => {
        const tx = x + Math.trunc((w - width(s)) / 2);
        if (menu && !i) {
          const low = /[pgyj]/.test(s) ? -1 : 1; // letters that hang below the line get a taller bar
          fill(x, y + 1, w, 10 - low); ink = 0; text(tx, ly - 3, s); ink = 1;
          ly += 8 - low;
        } else { text(tx, ly, s); ly += 10; }
      });
      if (lines.length > see) { // the scroll bar
        const sy = y + 12, sh = h - 14, ih = Math.max(Math.trunc(sh * see / lines.length), 4);
        rect(x + w - 7, sy, 5, sh);
        fill(x + w - 6, Math.trunc(sy + (first + 1 + room - see) / (lines.length - see) * (sh - ih)), 3, ih);
      }
    }
    const input = () => { // any press keeps the screen on; on a dark screen that is all it does
      const lit = on; on = true; off = now() + ON; say(""); return lit && now() - t0 >= BOOT && dead !== 1;
    };
    return {
      hold: [500, 3900],
      tick() {
        const t = now();
        if (dead) { if (dead > 1 && t >= dead) { dead = 1; on = false; say("The G2 is off. Press the Program or the Restart button to start it."); } return; }
        if (!joined && t - t0 >= WIFI) { joined = true; show(["Hoptics web page", "192.168.1.57/hoptics", "PIN 123456"], 20000); }
        if (bannerEnd && t >= bannerEnd) { banner = menu = null; bannerEnd = 0; }
        if (on && t >= off) { on = false; say("The screen went dark after 10 minutes, as on the radio. Press the Program button to wake it."); }
      },
      down() { if (dead === 1) { boot(false, true); return true; } return false; },
      click() {
        if (dead || !input()) return;
        if (menu) { sel = (sel + 1) % (menu.length - 1); return; }
        if (banner) return; // a message stays until it has been read or a long press closes it
        if (page === 4) say("On the radio, Meshtastic's own pages come next (messages, nodes, clock and more). The demo goes back to Home.");
        page = (page + 1) % 5; nav = now() + 2000;
      },
      long() {
        if (dead || !input()) return;
        if (banner) { banner = null; bannerEnd = 0; return; }
        if (!menu) { if (MENUS[page]) { menu = MENUS[page]; sel = 0; bannerEnd = now() + 30000; } return; }
        const pick = menu[sel + 1];
        menu = null; bannerEnd = 0;
        if (pick === "Sleep Screen") { on = false; say("The screen sleeps. Press the Program button to wake it."); }
        else if (pick === "Send Position") show(["Position", "Sent"], 3000);
        else if (pick !== "Back") say(`On the radio, ${pick} opens the next menu. The demo stops here.`);
      },
      longer() { // let go after about 4 seconds: off (not in the first 30 seconds after starting)
        if (dead || now() - t0 < 34000) return;
        on = true; show(["Shutting Down..."], 0); dead = now() + 2000;
      },
      restart() { boot(false); say(""); },
      draw() {
        if (!on) return false;
        font = F.a10;
        if (now() - t0 < BOOT) { splash(); return true; }
        PAGES[page]();
        if (now() < nav) navBar();
        if (menu || banner) box();
        return true;
      },
    };
  }

  // ==== Hoptics-MC dashboard roles (the repeater is shown)
  function mc(say) {
    const ON = 60000, BOOT = 4000, OFF = 3000;
    let t0, on, off, going, dead, clicks = 0, last = 0;
    const boot = (first) => { t0 = now() - (first ? BOOT : 0); on = true; off = now() + ON; going = 0; dead = false; clicks = 0; };
    boot(true);
    const mid = (y, s) => text(64 - (width(s) >> 1), y, s);
    return {
      hold: [1000],
      tick() {
        const t = now();
        if (dead) return;
        if (clicks && t - last >= 280) { if (clicks === 1) { on = true; off = t + ON; say(""); } clicks = 0; } // a double click does nothing
        if (on && t >= off) { on = false; say("The screen went dark after a minute, as on the radio. Press the Program button to wake it."); }
        if (going && t >= going) { dead = true; on = false; say("The G2 is off. Only the Restart button (or the power) starts it again."); }
      },
      down: () => false,
      click() { if (!dead) { clicks++; last = now(); } },
      long() { if (dead) return; if (clicks) { clicks = 0; return; } on = true; going = now() + OFF; },
      longer() {},
      restart() { boot(false); say(""); },
      draw() {
        if (!on) return false;
        font = F.f5;
        const boots = now() - t0 < BOOT;
        if (boots || going) {
          bits(0, 3, 128, hex(F.logo), true);
          mid(22, "https://meshcore.io");
          if (boots) mid(35, "v1.18.0 (15 Oct 2026)");
          mid(48, boots ? "< Repeater >" : "Turning OFF");
        } else {
          text(0, 0, "Hoptics Demo G2");
          text(0, 20, "FREQ: 910.525 SF7");
          text(0, 30, "BW: 62.50 CR: 5");
          text(0, 40, "IP: 192.168.1.57");
        }
        return true;
      },
    };
  }

  // ---- runs one of them on a canvas: HX_G2_OLED("mt" or "mc", canvas, where to put a line of help)
  window.HX_G2_OLED = (which, canvas, say) => {
    const radio = (which === "mt" ? mt : mc)(say);
    const ctx = canvas.getContext("2d", { alpha: false });
    canvas.width = W * DOT; canvas.height = H * DOT;
    let held = 0, long = false, seen = null;
    function paint() {
      if (held && !long && now() - held >= radio.hold[0]) { long = true; radio.long(); }
      radio.tick();
      px.fill(0); ink = 1;
      radio.draw();
      const key = px.join("");
      if (key === seen) return;
      seen = key;
      ctx.fillStyle = "#05080b"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#bfe9ff";
      for (let i = 0; i < px.length; i++) if (px[i]) ctx.fillRect((i % W) * DOT, Math.floor(i / W) * DOT, DOT, DOT);
    }
    const timer = setInterval(paint, 50);
    paint();
    return {
      px, // for the checks
      press(key) {
        if (key === "restart") { held = 0; radio.restart(); }
        else if (!held && !radio.down()) { held = now(); long = false; }
        paint();
      },
      release(key, lost) {
        if (key === "restart" || !held) return;
        const ms = now() - held;
        held = 0;
        if (!lost && !long && ms < radio.hold[0]) radio.click();
        else if (!lost && ms >= radio.hold[1]) radio.longer();
        paint();
      },
      stop() { clearInterval(timer); },
    };
  };
})();
