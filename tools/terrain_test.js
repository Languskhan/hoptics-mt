// Terrain maker core (site/terrain/terrain-core.js): areas, tile plans, sampling and the HXD2 file layout.
// node tools/terrain_test.js [out.hxd]   (optional: also writes a sample file for the console's own checker)
'use strict';
const path = require('path'), fs = require('fs');
require(path.join(__dirname, '../site/terrain/terrain-core.js'));
const T = globalThis.HxTerrain;
let fails = 0;
const check = (c, what) => { if (!c) { console.log('FAIL ' + what); fails++; } };

check(T.crc32(0, Buffer.from('123456789'), 0, 9) === 0xCBF43926, 'crc32 check value');

// areas: sizes, corners, limits
const a = T.area(38.66, -121.18, 150);
check(!a.err && a.w >= 8 && a.h >= 8 && a.w * a.h <= 61000, 'SMF-sized area grid ' + a.w + 'x' + a.h);
check(Math.abs(a.kx - 150) < 1 && Math.abs(a.ky - 150) < 1, 'area is 150 km square: ' + a.kx.toFixed(1) + ' x ' + a.ky.toFixed(1));
check(a.north === Math.fround(a.north), 'corners are float32 values');
for (const [la, lo, km] of [[0, 0, 50], [60, 10, 300], [-45, 170, 100], [79, -150, 50]]) {
  const b = T.area(la, lo, km); check(!b.err && b.w <= 1024 && b.h <= 1024 && b.east - b.west <= 8 && b.north - b.south <= 6, 'area ' + la + ',' + lo + ' ' + km);
}
for (const [la, lo, km, why] of [[81, 0, 50, 'polar'], [0, 179.9, 100, 'antimeridian'], [0, -179.9, 100, 'antimeridian'], [NaN, 0, 50, 'NaN'],
  [0, 0, 120, 'odd size'], [79.9, 0, 300, 'too wide'], [0, 200, 50, 'lon range']])
  check(!!T.area(la, lo, km).err, 'refused: ' + why);

// tile plans stay within the download cap and cover the whole area
for (const km of T.SIZES) for (const la of [0, 38.66, 64]) {
  const b = T.area(la, 10, km), p = T.plan(b);
  check(p.count <= 100 && p.z >= 4 && p.z <= 13, 'plan ' + la + ' ' + km + ': z' + p.z + ' ' + p.count + ' tiles');
}

// sampling against an analytic landscape: each tile pixel holds f() at its centre, terrarium-encoded
const f = (lat, lon) => 800 + 600 * Math.sin(lat * 40) * Math.cos(lon * 30) + 300 * Math.sin(lon * 7);
const b = T.area(46.5, 8.0, 100), p = T.plan(b), n = 256 * 2 ** p.z, cache = new Map();
const rgba = (tx, ty) => {
  const k = tx + ',' + ty; if (cache.has(k)) return cache.get(k);
  check(tx >= p.tx0 && tx <= p.tx1 && ty >= p.ty0 && ty <= p.ty1, 'sample stays inside the planned tiles ' + k);
  const d = new Uint8ClampedArray(256 * 256 * 4);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const X = tx * 256 + x + .5, Y = ty * 256 + y + .5;
    const lon = X / n * 360 - 180, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * Y / n))) * 180 / Math.PI;
    const v = f(lat, lon) + 32768, i = 4 * (y * 256 + x);
    d[i] = Math.floor(v / 256); d[i + 1] = Math.floor(v) % 256; d[i + 2] = Math.floor((v % 1) * 256); d[i + 3] = 255;
  }
  cache.set(k, d); return d;
};
const grid = T.sample(b, p, rgba);
let worst = 0;
for (let j = 0; j < b.h; j += 7) for (let i = 0; i < b.w; i += 7) {
  const lat = b.north - j * (b.north - b.south) / (b.h - 1), lon = b.west + i * (b.east - b.west) / (b.w - 1);
  worst = Math.max(worst, Math.abs(grid[j * b.w + i] - Math.max(0, f(lat, lon))));   // below 0 is stored as 0
}
check(worst < 8, 'sampled heights match the landscape (worst ' + worst.toFixed(1) + ' m)');
{ const sea = T.sample(b, p, () => { const d = new Uint8ClampedArray(256 * 256 * 4); for (let i = 0; i < d.length; i += 4) { d[i] = 127; d[i + 3] = 255; } return d; });
  check(sea.every((v) => v === 0), 'below sea level is 0'); }

// the file
const name = T.cleanName('  Swiss\tAlps  test ✓ ');
check(name === 'Swiss Alps test', 'name cleaned: "' + name + '"');
check(T.cleanName('x'.repeat(40)).length === 31, 'name cut to 31');
const bytes = T.encode(b, grid, name), v = new DataView(bytes.buffer);
check(bytes.length === 64 + b.w * b.h * 2, 'file size');
check(Buffer.from(bytes.slice(0, 4)).toString() === 'HXD2', 'magic');
check(v.getUint16(4, true) === b.w && v.getUint16(6, true) === b.h, 'grid size');
check(v.getFloat32(8, true) === b.west && v.getFloat32(16, true) === b.north, 'corners');
check(Buffer.from(bytes.slice(24, 24 + name.length)).toString() === name && bytes[24 + name.length] === 0, 'name field');
check(v.getUint32(60, true) === 0, 'spare is 0');
check(v.getUint32(56, true) === T.crc32(T.crc32(0, bytes, 0, 56), bytes, 64, bytes.length), 'crc');
check(v.getUint16(64 + 2 * 5, true) === grid[5], 'grid little-endian');
let threw = false; try { T.encode(b, grid, ' ✓ '); } catch (e) { threw = true; } check(threw, 'empty name refused');
if (process.argv[2]) fs.writeFileSync(process.argv[2], bytes);

// typed and pasted coordinates
check(T.parseNum('38.66') === 38.66 && T.parseNum(' -121.18 ') === -121.18 && T.parseNum('46,5') === 46.5 && T.parseNum('38.66°') === 38.66, 'numbers');
check(Number.isNaN(T.parseNum('')) && Number.isNaN(T.parseNum('1e5')) && Number.isNaN(T.parseNum('12abc')) && Number.isNaN(T.parseNum('46,5,1')), 'not numbers');
const pairs = [['38.66, -121.18', [38.66, -121.18]], ['38.66 -121.18', [38.66, -121.18]], ['38.66,-121.18', [38.66, -121.18]],
  ['46.5,8.1', [46.5, 8.1]], ['38.66; -121.18', [38.66, -121.18]], [' -33.9 , 151.2 ', [-33.9, 151.2]]];
for (const [t, want] of pairs) { const g = T.parsePair(t); check(g && g[0] === want[0] && g[1] === want[1], 'pair ' + t); }
for (const t of ['46,5', '38.66', '', '1, 2, 3', 'abc, def']) check(T.parsePair(t) === null, 'not a pair: ' + t);
check(T.cleanName('São Paulo Zürich') === 'Sao Paulo Zurich' && T.cleanName('東京') === '', 'accents kept as plain letters');
{ const e = T.area(72, 0, 300).err; check(e && /250 km|200 km/.test(e), 'too-wide message names a size that fits: ' + e); }

// PNG decoder: every filter type, RGB and RGBA, against the raw pixels (zlib here, DecompressionStream in the page)
(async () => {
  const zlib = require('zlib');
  const crcT = (b) => T.crc32(0, b, 0, b.length);
  const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'ascii'); data.copy(b, 8);
    b.writeUInt32BE(crcT(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
  const png = (px, bpp, filt) => {               // px: 256*256*bpp bytes; filt(y) -> 0..4
    const st = 256 * bpp, raw = Buffer.alloc(256 * (st + 1));
    for (let y = 0; y < 256; y++) {
      const f = filt(y); raw[y * (st + 1)] = f;
      for (let x = 0; x < st; x++) {
        const v = px[y * st + x], a = x >= bpp ? px[y * st + x - bpp] : 0, b = y ? px[(y - 1) * st + x] : 0, c = x >= bpp && y ? px[(y - 1) * st + x - bpp] : 0;
        let pr = 0;
        if (f === 1) pr = a; else if (f === 2) pr = b; else if (f === 3) pr = (a + b) >> 1;
        else if (f === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        raw[y * (st + 1) + 1 + x] = (v - pr) & 255;
      }
    }
    const ih = Buffer.alloc(13); ih.writeUInt32BE(256, 0); ih.writeUInt32BE(256, 4); ih[8] = 8; ih[9] = bpp === 4 ? 6 : 2;
    const z = zlib.deflateSync(raw); return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih),
      chunk('IDAT', z.subarray(0, 1000)), chunk('IDAT', z.subarray(1000)), chunk('IEND', Buffer.alloc(0))]);   // split IDAT too
  };
  let seed = 3; const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) >>> 8 & 255;
  for (const bpp of [3, 4]) {
    const px = Buffer.alloc(256 * 256 * bpp); for (let i = 0; i < px.length; i++) px[i] = rnd();
    for (const [nm, filt] of [['none', () => 0], ['sub', () => 1], ['up', () => 2], ['avg', () => 3], ['paeth', () => 4], ['mixed', (y) => y % 5]]) {
      const out = await T.decodePng(png(px, bpp, filt)); let ok = out.length === 256 * 256 * 4;
      for (let i = 0; ok && i < 256 * 256; i++) for (let k = 0; k < 3; k++) if (out[4 * i + k] !== px[i * bpp + k]) { ok = false; break; }
      check(ok, 'PNG ' + (bpp === 3 ? 'RGB' : 'RGBA') + ' filter ' + nm);
    }
  }
  const good = png(Buffer.alloc(256 * 256 * 3), 3, () => 0);
  for (const [why, b] of [['not a PNG', Buffer.from('hello world, this is not a png file')], ['cut short', good.subarray(0, 60)],
    ['16-bit', (() => { const c = Buffer.from(good); c[24] = 16; return c; })()], ['interlaced', (() => { const c = Buffer.from(good); c[28] = 1; return c; })()],
    ['bad filter', png(Buffer.alloc(256 * 256 * 3), 3, () => 7)],
    ['too much data', (() => { const ih = Buffer.alloc(13); ih.writeUInt32BE(256, 0); ih.writeUInt32BE(256, 4); ih[8] = 8; ih[9] = 2;
      return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(Buffer.alloc(50 * 1024 * 1024))), chunk('IEND', Buffer.alloc(0))]); })()],
    ['no IHDR', Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IDAT', zlib.deflateSync(Buffer.alloc(10))), chunk('IEND', Buffer.alloc(0))])],
    ['huge chunk length', (() => { const c = Buffer.from(good); c.writeUInt32BE(0xFFFFFFF0, 33); return c; })()]]) {
    let threw = false; try { await T.decodePng(b); } catch (e) { threw = true; } check(threw, 'PNG refused: ' + why);
  }
  console.log(fails ? 'terrain: ' + fails + ' FAILED' : 'terrain: all passed');
  process.exit(fails ? 1 : 0);
})();

