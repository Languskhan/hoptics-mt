// Runs the P4 Console browser demo (out/hx-p4.wasm) in Node: starts it, taps through every page on the rail, plays
// the Try page's guided tour (site/try/p4-tour.js) step by step, saves PNGs to demo/p4/shots/, checks hostile input
// doesn't trap and reports how long a frame takes. node demo/p4/test.js   (after demo/p4/build.sh). MIT licence.
"use strict";
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const vm = require("vm");
const W = 1024, H = 600;

function png(file, rgb565) {
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const c = rgb565[y * W + x], o = y * (W * 3 + 1) + 1 + x * 3;
      raw[o] = ((c >> 11) & 31) * 255 / 31; raw[o + 1] = ((c >> 5) & 63) * 255 / 63; raw[o + 2] = (c & 31) * 255 / 31;
    }
  const crcT = [...Array(256)].map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (~c) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(H, 4); ih[8] = 8; ih[9] = 2;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ih), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}

(async () => {
  const out = path.join(__dirname, "shots");
  fs.mkdirSync(out, { recursive: true });
  let mem;
  const wasi = {
    fd_write: (fd, iov, n, o) => { const v = new DataView(mem.buffer); let t = 0; for (let i = 0; i < n; i++) t += v.getUint32(iov + i * 8 + 4, true); v.setUint32(o, t, true); return 0; },
    fd_close: () => 0, fd_seek: () => 70,
    clock_time_get: (id, prec, o) => { new DataView(mem.buffer).setBigUint64(o, BigInt(Date.now()) * 1000000n, true); return 0; },
    environ_sizes_get: (c, b) => { const v = new DataView(mem.buffer); v.setUint32(c, 0, true); v.setUint32(b, 0, true); return 0; },
    environ_get: () => 0,
    fd_prestat_get: () => 8, // EBADF: no folders at all, so every file open fails
    proc_exit: (c) => { throw new Error(`exit ${c}`); },
  };
  const wasiAll = new Proxy(wasi, { get: (o, k) => o[k] || (() => 52) }); // anything else: ENOSYS
  const { instance } = await WebAssembly.instantiate(fs.readFileSync(path.join(__dirname, "out", "hx-p4.wasm")), { wasi_snapshot_preview1: wasiAll, hx: { tile: () => 0 } });
  const e = instance.exports;
  mem = e.memory;
  e._initialize();
  if (e.hx_init(0, 320, 240, 1, 0)) throw new Error("accepted a wrong screen size");
  let t0 = Date.now();
  if (!e.hx_init(0, W, H, 7, -8)) throw new Error("init failed");
  console.log(`init ${Date.now() - t0} ms`);
  let t = 0, worst = 0, sum = 0, n = 0;
  const run = (ms) => { for (const end = t + ms; t < end;) { t += 33; const a = performance.now(); e.hx_frame(t); const d = performance.now() - a; worst = Math.max(worst, d); sum += d; n++; } };
  const shot = (name) => png(path.join(out, `${name}.png`), new Uint16Array(mem.buffer, e.hx_fb(), W * H));
  const tap = (x, y) => { e.hx_touch(x, y, 1); run(66); e.hx_touch(x, y, 0); run(500); };
  run(1000); shot("00_home");
  const rail = { map: 145, chasqui: 205, fleet: 265, chats: 325, region: 385, radio: 445, alerts: 505, settings: 565, home: 85 };
  for (const [name, y] of Object.entries(rail)) { tap(48, y); run(800); shot(`01_${name}`); }
  e.hx_scroll(560, 400, 120); run(500); shot("02_scrolled");
  // the guided tour, as the page plays it
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../../site/try/p4-tour.js"), "utf8"), ctx);
  const tour = ctx.window.HX_P4_TOUR;
  if (!Array.isArray(tour) || !tour.length) throw new Error("no tour");
  let i = 0;
  for (const s of tour) {
    run(s.wait || 0);
    if (s.tap) tap(s.tap[0], s.tap[1]);
    if (s.drag) { const [x1, y1, x2, y2] = s.drag; e.hx_touch(x1, y1, 1); for (let k = 1; k <= 10; k++) { e.hx_touch(x1 + (x2 - x1) * k / 10, y1 + (y2 - y1) * k / 10, 1); run(33); } e.hx_touch(x2, y2, 0); run(600); }
    if (s.type) { for (const c of s.type) e.hx_key(c.codePointAt(0)); run(200); }
    if (s.key) { e.hx_key(s.key); run(300); }
    shot(`10_tour_${String(++i).padStart(2, "0")}`);
  }
  for (const k of [0, 0xd800, 0x7fffffff, 0xffffffff, 0x110200]) e.hx_key(k);
  e.hx_touch(-5000, 99999, 1); run(50); e.hx_touch(1e9, -1e9, 0); run(50);
  e.hx_scroll(-1, 99999, 1 << 30); e.hx_scroll(5, 5, -(1 << 30)); run(100);
  console.log(`frames ${n}, average ${(sum / n).toFixed(2)} ms, worst ${worst.toFixed(1)} ms, backlight ${e.hx_backlight()}`);
  console.log("p4 ok");
})().catch((err) => { console.error(err); process.exit(1); });
