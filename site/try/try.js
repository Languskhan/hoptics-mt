// The Try page: runs the real Hoptics screens (compiled to WebAssembly from the firmware's own UI code) inside a
// drawing of each radio. Everything shown is made up, there is no radio and nothing is sent anywhere: the module can
// only draw into its own memory, and this script only gives it a clock. MIT licence.
"use strict";
(() => {
  const K = { UP: 0x110000, DOWN: 0x110001, LEFT: 0x110002, RIGHT: 0x110003, ENTER: 0x110004, BACK: 0x110005, HOME: 0x110006,
    BKSP: 0x110007, TAB: 0x110008, QUICK: 0x110009, ADVERT: 0x11000a, ADVERT_FLOOD: 0x11000b, GOTO: 0x110100 };
  const TAB = { home: 0, map: 1, live: 2, nodes: 3, chats: 4, more: 5 };
  const $ = (id) => document.getElementById(id);
  const devices = window.HX_TRY_DEVICES || [];
  const stage = $("stage"), art = $("art"), screen = $("screen"), picker = $("picker"), hint = $("hint"), status = $("status"), webBtn = $("webBtn"), signin = $("signin");
  const finger = $("finger"), tourBox = $("tour"), tourSay = $("tourSay"), tourBtn = $("tourBtn"), fullBtn = $("fullBtn"), fullOut = $("fullOut"), stageWrap = $("stageWrap");
  const themeRow = $("themeRow"), themePick = $("themePick");
  const ctx = screen.getContext("2d", { alpha: false });
  const modules = new Map(); // wasm file -> compiled module (fetched once)
  let run = null; // the running device: { dev, ex, mem, img, rgba }
  let oled = null; // the Station G2: no demo module, its small screen is drawn by g2-oled.js
  let gen = 0;

  // ---- the module's few needs from its "operating system": a clock, and somewhere for printf to go (nowhere).
  // No folders are given to it (fd_prestat_get says there are none), so it can't open a single file; anything else
  // it asks for gets "not supported".
  function wasi(get) {
    const own = {
      fd_write: (fd, iov, n, out) => { const v = new DataView(get().buffer); let t = 0; for (let i = 0; i < n; i++) t += v.getUint32(iov + i * 8 + 4, true); v.setUint32(out, t, true); return 0; },
      fd_close: () => 0,
      fd_seek: () => 70, // ESPIPE
      clock_time_get: (id, prec, out) => { new DataView(get().buffer).setBigUint64(out, BigInt(Date.now()) * 1000000n, true); return 0; },
      environ_sizes_get: (c, b) => { const v = new DataView(get().buffer); v.setUint32(c, 0, true); v.setUint32(b, 0, true); return 0; },
      environ_get: () => 0,
      fd_prestat_get: () => 8, // EBADF: no folders
      proc_exit: (c) => { throw new Error(`exit ${c}`); },
    };
    return new Proxy(own, { get: (o, k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : () => 52) }); // ENOSYS
  }
  async function compile(file) {
    if (!modules.has(file)) {
      const p = (async () => {
        const r = await fetch(file, { credentials: "omit" });
        if (!r.ok) throw new Error(`${file}: ${r.status}`);
        if (WebAssembly.compileStreaming && (r.headers.get("content-type") || "").includes("application/wasm"))
          return WebAssembly.compileStreaming(r);
        return WebAssembly.compile(await r.arrayBuffer());
      })();
      modules.set(file, p);
      p.catch(() => modules.delete(file));
    }
    return modules.get(file);
  }

  // ---- the drawing's own buttons (tools/make_m9_art.py writes where they are): pressing one presses the radio's key
  const HOT = { m9: () => window.HX_M9_KEYS, g2: () => window.HX_G2_KEYS };
  const NAMED = { up: K.UP, down: K.DOWN, left: K.LEFT, right: K.RIGHT, enter: K.ENTER, back: K.BACK, home: K.HOME, bksp: K.BKSP,
    quick: K.QUICK, advert: K.ADVERT, chats: K.GOTO + TAB.chats, map: K.GOTO + TAB.map };
  let shift = false, alt = false; // aA and alt / Sym: for the next key only, as on the radio
  function hotKeys(dev, place) {
    stage.querySelectorAll(".ty-hot").forEach((b) => b.remove());
    const list = dev.hot && HOT[dev.hot] && HOT[dev.hot]();
    if (!Array.isArray(list)) return;
    for (const [x, y, w, h, key, label, sec] of list) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "ty-hot";
      b.setAttribute("aria-label", label === " " ? "space" : String(label));
      b.tabIndex = -1; // the keyboard already reaches every key; these are for pointers
      Object.assign(b.style, place(x, y, w, h));
      if (dev.oled) { // pressed and let go, like the button itself: how long it was held counts
        b.dataset.hold = key;
        b.tabIndex = 0;
        b.addEventListener("pointerdown", (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); stage.focus({ preventScroll: true }); g2Press(key); });
        b.addEventListener("pointerup", () => g2Release(key));
        b.addEventListener("pointercancel", () => g2Release(key, true));
        b.addEventListener("contextmenu", (e) => e.preventDefault()); // a long press on a phone
        stage.append(b);
        continue;
      }
      let held = 0;
      b.addEventListener("pointerdown", (e) => { e.preventDefault(); b.classList.add("down"); held = performance.now(); });
      const release = (fire) => {
        if (!b.classList.contains("down")) return;
        b.classList.remove("down");
        if (!fire || !run) return;
        stage.focus({ preventScroll: true });
        if (key === "none") return;
        if (key === "shift") { shift = !shift; return; }
        if (key === "alt") { alt = !alt; return; }
        if (key === "advert" && performance.now() - held > 700) { run.ex.hx_key(K.ADVERT_FLOOD); return; }
        let k = NAMED[key];
        if (!k) {
          let ch = alt && sec ? sec : shift ? key.toUpperCase() : key;
          k = ch.codePointAt(0);
          shift = alt = false;
        }
        run.ex.hx_key(k);
      };
      b.addEventListener("pointerup", () => release(true));
      b.addEventListener("pointerleave", () => release(false));
      b.addEventListener("pointercancel", () => release(false));
      stage.append(b);
    }
  }

  // the G2's buttons, by pointer or keyboard (Enter and Space press the Program button, or the button the keyboard is on)
  const g2Light = (key, lit) => stage.querySelectorAll(".ty-hot").forEach((b) => { if (b.dataset.hold === key) b.classList.toggle("down", lit); });
  function g2Press(key) { if (oled) { g2Light(key, true); oled.press(key); } }
  function g2Release(key, lost) { if (oled) { g2Light(key, false); oled.release(key, lost); } } // lost: not a press after all
  const g2Key = (e) => (oled && (e.key === "Enter" || e.key === " ") && !e.ctrlKey && !e.metaKey && !e.altKey ? (e.target.dataset.hold || "prog") : "");
  stage.addEventListener("keydown", (e) => { const k = g2Key(e); if (k) { e.preventDefault(); if (!e.repeat) g2Press(k); } });
  stage.addEventListener("keyup", (e) => { const k = g2Key(e); if (k) { e.preventDefault(); g2Release(k); } });
  stage.addEventListener("focusout", () => { g2Release("prog", true); g2Release("restart", true); });

  async function start(dev, tourToo = true, theme = dev.board) {
    const my = ++gen;
    run = null;
    if (oled) { oled.stop(); oled = null; }
    tourStop(false);
    tourBox.hidden = !dev.tour;
    fullBtn.hidden = !dev.wide;
    if (!dev.wide) fillPage(false);
    themeRow.hidden = true;
    stage.classList.toggle("ty-wide", !!dev.wide);
    screen.style.filter = "";
    // the part of the drawing shown fills the stage; the drawing and the screen are placed as fractions of that part
    const [vx, vy, vw, vh] = dev.vb, [cx, cy, cw, ch] = dev.crop || dev.vb, [sx, sy, sw, sh] = dev.scr || [0, 0, 0, 0];
    const pct = (v) => `${v * 100}%`;
    stage.style.setProperty("--ar", `${cw} / ${ch}`);
    stage.style.setProperty("--arn", String(cw / ch));
    art.src = dev.art;
    art.alt = `${dev.name} running Hoptics`;
    Object.assign(art.style, { left: pct((vx - cx) / cw), top: pct((vy - cy) / ch), width: pct(vw / cw), height: pct(vh / ch) });
    Object.assign(screen.style, { left: pct((sx - cx) / cw), top: pct((sy - cy) / ch), width: pct(sw / cw), height: pct(sh / ch) });
    shift = alt = false;
    hotKeys(dev, (x, y, w, h) => ({ left: pct((x - cx) / cw), top: pct((y - cy) / ch), width: pct(w / cw), height: pct(h / ch) }));
    hint.textContent = dev.hint;
    webBtn.href = dev.web;
    webBtn.hidden = !dev.web;
    signin.textContent = dev.signin || "";
    signin.hidden = !dev.signin;
    stage.classList.toggle("ty-noscreen", !dev.wasm && !dev.oled);
    stage.classList.toggle("ty-oled", !!dev.oled);
    document.querySelectorAll(".ty-keys").forEach((k) => { if (!dev.wasm) k.hidden = true; });
    for (const b of picker.querySelectorAll("button")) b.setAttribute("aria-pressed", b.dataset.id === dev.id ? "true" : "false");
    try { history.replaceState(null, "", `#${dev.id}`); } catch (e) { /* file:// */ }
    status.textContent = "";
    if (dev.oled) { screen.hidden = false; oled = window.HX_G2_OLED(dev.oled, screen, (t) => { status.textContent = t; }); return; }
    if (!dev.wasm) { screen.hidden = true; return; }
    screen.hidden = false;
    screen.width = dev.w; screen.height = dev.h;
    ctx.fillStyle = "#05080c"; ctx.fillRect(0, 0, dev.w, dev.h);
    document.querySelectorAll(".ty-keys").forEach((k) => { k.hidden = dev.keys === false; });
    document.querySelectorAll("[data-only]").forEach((el) => { el.hidden = !el.dataset.only.split(" ").includes(dev.id); });
    document.querySelectorAll("[data-fw-only]").forEach((el) => { el.hidden = el.dataset.fwOnly !== dev.fw; });
    // the last tab is More on Hoptics-MC and Stats on Hoptics MT
    const last = document.querySelector('[data-key="tab:more"]');
    if (last) last.textContent = dev.fw === "mt" ? "Stats" : "More";
    status.textContent = "Starting…";
    try {
      const mod = await compile(dev.wasm);
      if (my !== gen) return;
      let mem = null;
      const inst = await WebAssembly.instantiate(mod, { wasi_snapshot_preview1: wasi(() => mem), hx: { tile: () => 0 } });
      if (my !== gen) return;
      const ex = inst.exports;
      mem = ex.memory;
      ex._initialize();
      const tz = Math.max(-12, Math.min(14, Math.round(-new Date().getTimezoneOffset() / 60)));
      const seed = (crypto.getRandomValues(new Uint32Array(1))[0] >>> 0) || 1;
      if (!ex.hx_init(theme, dev.w, dev.h, seed, tz)) throw new Error("the demo didn't start");
      run = { dev, ex, mem, t0: performance.now(), img: ctx.createImageData(dev.w, dev.h), bl: -1 };
      run.rgba = new Uint32Array(run.img.data.buffer);
      status.textContent = "";
      themeRow.hidden = !(ex.hx_theme || dev.fw === "p4");
      themePick.value = String(dev.fw === "p4" ? theme : 0);
      if (dev.tour && tourToo) tourStart(dev);
    } catch (e) {
      if (my === gen) status.textContent = "This browser couldn't start the demo. A recent Chrome, Edge, Firefox or Safari runs it.";
    }
  }

  // ---- drawing: about 30 frames a second, RGB565 from the module to the canvas
  let last = 0;
  const lut5 = new Uint8Array(32).map((_, i) => (i * 255 + 15) / 31), lut6 = new Uint8Array(64).map((_, i) => (i * 255 + 31) / 63);
  function frame(now) {
    requestAnimationFrame(frame);
    if (!run || now - last < 30 || document.hidden) return;
    last = now;
    const { ex, dev, rgba } = run;
    try {
      // the first frame's timestamp can be a little before t0: never let that wrap round to 49 days (a black screen)
      ex.hx_frame(Math.max(0, now - run.t0) >>> 0);
      // the console asked to restart (a new theme): start it again with the theme it saved
      const rs = ex.hx_restart ? ex.hx_restart() : 0;
      if (rs) { run = null; start(dev, false, rs - 1); return; }
      if (ex.hx_backlight) { // the console dims itself: show it, but keep a lit screen readable
        const bl = ex.hx_backlight();
        if (bl !== run.bl) { run.bl = bl; screen.style.filter = bl >= 100 ? "" : bl <= 0 ? "brightness(0.04)" : `brightness(${(0.6 + bl * 0.004).toFixed(2)})`; }
      }
      if (ex.hx_dirty && !ex.hx_dirty()) return; // nothing changed on the screen
      const px = new Uint16Array(run.mem.buffer, ex.hx_fb(), dev.w * dev.h);
      for (let i = 0; i < px.length; i++) {
        const c = px[i];
        rgba[i] = 0xff000000 | (lut5[c & 31] << 16) | (lut6[(c >> 5) & 63] << 8) | lut5[c >> 11];
      }
      ctx.putImageData(run.img, 0, 0);
    } catch (e) {
      run = null;
      status.textContent = "The demo stopped. Reload the page to start it again.";
    }
  }
  requestAnimationFrame(frame);

  // ---- touch / mouse on the screen
  function at(e) {
    const r = screen.getBoundingClientRect();
    if (run.dev.w > run.dev.h && r.height > r.width) // turned on its side (try.css: full page on an upright phone)
      return [Math.floor(((e.clientY - r.top) / r.height) * run.dev.w), Math.floor(((r.right - e.clientX) / r.width) * run.dev.h)];
    return [Math.floor(((e.clientX - r.left) / r.width) * run.dev.w), Math.floor(((e.clientY - r.top) / r.height) * run.dev.h)];
  }
  screen.addEventListener("pointerdown", (e) => {
    if (!run) return;
    if (e.isTrusted) tourStop(false);
    e.preventDefault();
    screen.setPointerCapture(e.pointerId);
    screen.focus({ preventScroll: true });
    run.ex.hx_touch(...at(e), 1);
  });
  screen.addEventListener("pointermove", (e) => { if (run && e.buttons) run.ex.hx_touch(...at(e), 1); });
  const up = (e) => { if (run) run.ex.hx_touch(...at(e), 0); };
  screen.addEventListener("pointerup", up);
  screen.addEventListener("pointercancel", up);
  // the mouse wheel scrolls lists like a drag would
  screen.addEventListener("wheel", (e) => {
    if (!run) return;
    e.preventDefault();
    tourStop(false);
    if (run.ex.hx_scroll) { const [x, y] = at(e); run.ex.hx_scroll(x, y, Math.max(-240, Math.min(240, Math.round(e.deltaMode ? e.deltaY * 40 : e.deltaY)))); }
    else run.ex.hx_key(e.deltaY > 0 ? K.DOWN : K.UP);
  }, { passive: false });

  // ---- keys: the visitor's keyboard stands in for the radio's (once the radio has been clicked)
  const named = { ArrowUp: K.UP, ArrowDown: K.DOWN, ArrowLeft: K.LEFT, ArrowRight: K.RIGHT, Enter: K.ENTER, Escape: K.BACK, Backspace: K.BKSP, Tab: K.TAB, Home: K.HOME };
  stage.addEventListener("keydown", (e) => {
    if (!run || e.ctrlKey || e.metaKey || e.altKey) return;
    let k = named[e.key];
    if (!k && [...e.key].length === 1) k = e.key.codePointAt(0);
    if (!k) return;
    e.preventDefault();
    tourStop(false);
    run.ex.hx_key(k);
  });
  document.querySelectorAll("[data-key]").forEach((b) => b.addEventListener("click", () => {
    if (!run) return;
    const v = b.dataset.key;
    run.ex.hx_key(v.startsWith("tab:") ? K.GOTO + TAB[v.slice(4)] : K[v]);
    stage.focus({ preventScroll: true });
  }));

  // ---- the guided tour: a pretend person uses the radio (p4-tour.js). A ghost fingertip moves to each spot and taps
  // it through the same calls a visitor's touches use; a caption says what is happening. Any touch, key or wheel
  // from the visitor stops it at once.
  const TOURS = { p4: () => window.HX_P4_TOUR };
  let tour = null;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  function place(x, y) { // console pixels -> % of the stage, inside the screen's box
    const d = run.dev, [cx, cy, cw, ch] = d.crop || d.vb, [sx, sy, sw, sh] = d.scr;
    finger.style.left = `${((sx - cx + (x / d.w) * sw) / cw) * 100}%`;
    finger.style.top = `${((sy - cy + (y / d.h) * sh) / ch) * 100}%`;
  }
  function tourStart(dev) {
    const steps = TOURS[dev.tour] && TOURS[dev.tour]();
    if (!Array.isArray(steps) || !run) return;
    tour = { steps, i: 0, my: gen, timers: [] };
    tourBox.classList.add("on");
    tourBtn.textContent = "Stop the tour";
    tourSay.textContent = "";
    finger.hidden = true;
    tourNext();
  }
  function tourStop(finished) {
    if (!tour) return;
    tour.timers.forEach(clearTimeout);
    if (tour.held && run && tour.my === gen) run.ex.hx_touch(tour.held[0], tour.held[1], 0); // never leave a finger down
    tour = null;
    finger.hidden = true;
    finger.classList.remove("press");
    tourBox.classList.remove("on");
    tourBtn.textContent = "Replay the tour";
    if (!finished) tourSay.textContent = "Your turn: the radio is yours. Replay the tour any time.";
  }
  const later = (fn, ms) => { const t = tour; t.timers.push(setTimeout(() => { if (tour === t && t.my === gen && run) fn(); }, ms)); };
  function tourNext() {
    const t = tour;
    if (t.i >= t.steps.length) { tourStop(true); return; }
    const s = t.steps[t.i++];
    later(() => tourDo(s), Math.max(0, +s.wait || 0));
  }
  function tourDo(s) {
    if (s.say) tourSay.textContent = s.say;
    if (Array.isArray(s.tap)) {
      const [x, y] = s.tap;
      const first = finger.hidden;
      finger.hidden = false;
      place(x, y);
      later(() => {
        finger.classList.add("press");
        tour.held = [x, y];
        run.ex.hx_touch(x, y, 1);
        later(() => { run.ex.hx_touch(x, y, 0); tour.held = null; finger.classList.remove("press"); tourNext(); }, 120);
      }, first || reduce.matches ? 250 : 650);
    } else if (typeof s.type === "string") {
      const chars = [...s.type];
      const one = (i) => { if (i >= chars.length) { tourNext(); return; } run.ex.hx_key(chars[i].codePointAt(0)); later(() => one(i + 1), 55); };
      one(0);
    } else if (s.key) { run.ex.hx_key(s.key); tourNext(); }
    else tourNext();
  }
  tourBtn.addEventListener("click", () => {
    const dev = run && run.dev;
    if (tour) { tourStop(false); return; }
    if (dev && dev.tour) start(dev, true); // a fresh console, then the tour from the start
  });
  // a hidden tab stops drawing, so its tour would tap a frozen screen: stop it
  document.addEventListener("visibilitychange", () => { if (document.hidden) tourStop(false); });

  // ---- full screen, for the big console (the wrapper goes full screen; the radio keeps its shape inside it)
  // An iPhone has full screen for videos only: there the radio's screen fills the page instead.
  function fillPage(on) {
    if (on === stageWrap.classList.contains("ty-fill")) return;
    stageWrap.classList.toggle("ty-fill", on);
    document.documentElement.classList.toggle("ty-filled", on);
    fullOut.hidden = !on;
    (on ? fullOut : fullBtn).focus({ preventScroll: true });
  }
  fullBtn.addEventListener("click", () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else if (stageWrap.requestFullscreen) stageWrap.requestFullscreen().catch(() => fillPage(true));
    else fillPage(true);
  });
  fullOut.addEventListener("click", () => fillPage(false));
  document.addEventListener("fullscreenchange", () => { fullBtn.textContent = document.fullscreenElement ? "Leave full screen" : "Full screen"; });

  // ---- the theme: the same 15 on every radio, in the firmware's order (hoptics-mc hoptics/ui/hx_themes.h). The console
  // restarts to change it, as the real one does; a radio changes at once
  for (const [i, n] of ["Hoptics", "Plain", "8-Bit", "Containment", "Terminal", "Rainbow", "Waifu", "Field Ops", "Bunker", "Bluffman",
    "Night red", "Amber CRT", "Dracula", "Waterfall", "E-paper"].entries()) themePick.append(new Option(n, String(i)));
  themePick.addEventListener("change", () => {
    if (!run) return;
    tourStop(false);
    if (run.ex.hx_theme) run.ex.hx_theme(+themePick.value);
    else start(run.dev, false, +themePick.value);
  });
  themePick.addEventListener("pointerdown", () => { if (run && run.ex.hx_theme) themePick.value = String(run.ex.hx_theme(-1)); }); // picked on the radio itself

  // ---- the device picker: a heading for each firmware, then its radios
  const groups = { p4: "Hoptics P4 Console · MeshCore", mc: "Hoptics-MC · MeshCore", mt: "Hoptics MT · Meshtastic" };
  for (const [fwId, title] of Object.entries(groups)) {
    const list = devices.filter((d) => d.fw === fwId);
    if (!list.length) continue;
    const h = document.createElement("p");
    h.className = "ty-group mono";
    h.textContent = title;
    picker.append(h);
    for (const d of list) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "ty-pick";
      b.dataset.id = d.id;
      b.dataset.fw = d.fw;
      b.setAttribute("aria-pressed", "false");
      const fw = document.createElement("span"); fw.className = "ty-fw"; fw.textContent = d.fw.toUpperCase();
      const nm = document.createElement("span"); nm.textContent = d.name;
      b.append(fw, nm);
      if (d.tour) { const nw = document.createElement("span"); nw.className = "ty-new mono"; nw.textContent = "TOUR"; b.append(nw); }
      b.addEventListener("click", () => {
        start(d);
        if (matchMedia("(max-width: 860px)").matches) stage.scrollIntoView({ behavior: "smooth", block: "center" }); // the radio is above the list
      });
      picker.append(b);
    }
  }
  const want = devices.find((d) => `#${d.id}` === location.hash) || devices[0];
  if (want) start(want);
  // a link on this page to another radio (#id)
  addEventListener("hashchange", () => {
    const d = devices.find((x) => `#${x.id}` === location.hash);
    if (d && (!run || run.dev !== d)) { start(d); stage.scrollIntoView({ behavior: "smooth", block: "center" }); }
  });
})();
