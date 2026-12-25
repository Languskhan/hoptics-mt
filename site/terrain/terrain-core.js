// Hoptics terrain maker: turns a spot and a size into a Holo Terrain file (terrain.hxd) for the CrowPanel 10.1" Console.
// Pure functions (no page access), so the page and the Node test use the same code. Format: hoptics-p4
// firmware/main/dem_fmt.h (HXD2). The console checks every field again; this side only has to be right, not trusted.
'use strict';
(function (root) {
  const TILE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/';   // Terrain Tiles on AWS (open data)
  const HDR = 64, GRID_MAX = 512, PTS_MAX = 66000, CELLS = 60000, TILES_MAX = 100, H_MAX = 9000, NAME_MAX = 31;
  const SIZES = [50, 100, 150, 200, 250, 300];                                    // km across, offered on the page

  // The area: a square of size km around lat, lon. Returns null and a reason if the console can't take it.
  function area(lat, lon, sizeKm) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -80 || lat > 80 || lon < -180 || lon > 180)
      return { err: 'Latitude must be between -80 and 80, and longitude between -180 and 180.' };
    if (!SIZES.includes(sizeKm)) return { err: 'Pick one of the area sizes.' };
    const half = sizeKm / 2, cos = Math.cos(lat * Math.PI / 180);
    const dlat = half / 110.57, dlon = half / (111.32 * cos);
    const a = { west: lon - dlon, east: lon + dlon, north: lat + dlat, south: lat - dlat };
    if (a.west < -180 || a.east > 180) return { err: 'This area crosses the 180° line, which isn\'t supported. Move the centre a little.' };
    if (a.north > 85 || a.south < -85) return { err: 'Too close to the pole for this map.' };
    // The file stores float32 corners: use exactly what the console will read back, and check the width after that
    // (rounding can push an area just past the console's 8 degrees).
    for (const k of ['west', 'east', 'north', 'south']) a[k] = Math.fround(a[k]);
    if (Math.fround(a.east - a.west) > 8 - 1e-4) {
      const fit = SIZES.filter((k) => 2 * (k / 2) / (111.32 * cos) <= 8 - 1e-3).pop();
      return { err: 'That size is too wide this far from the equator.' + (fit ? ' The biggest that fits here is ' + fit + ' km.' : '') };
    }
    a.kx = (a.east - a.west) * 111.32 * Math.cos((a.north + a.south) / 2 * Math.PI / 180);
    a.ky = (a.north - a.south) * 110.57;
    const cell = Math.max(Math.sqrt(a.kx * a.ky / CELLS), 0.1);                    // km between grid points (SMF: ~0.65)
    a.w = Math.min(GRID_MAX, Math.max(8, Math.round(a.kx / cell) + 1));
    a.h = Math.min(GRID_MAX, Math.max(8, Math.round(a.ky / cell) + 1));
    a.cell = cell;
    return a;
  }

  // Web Mercator pixel of a point at zoom z (256-pixel tiles).
  function mercPx(lat, lon, z) {
    const n = 256 * Math.pow(2, z);
    return [(lon + 180) / 360 * n, (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n];
  }
  // Which tiles: fine enough for the grid, but never more than TILES_MAX downloads.
  function plan(a) {
    const midLat = (a.north + a.south) / 2, cos = Math.cos(midLat * Math.PI / 180);
    let z = Math.ceil(Math.log2(156543.03 * cos / (a.cell * 1000 / 2)));            // a tile pixel at most half a grid cell
    z = Math.min(13, Math.max(4, z));
    for (;;) {
      const [x0, y0] = mercPx(a.north, a.west, z), [x1, y1] = mercPx(a.south, a.east, z);
      const last = Math.pow(2, z) - 1, cl = (t) => Math.min(last, Math.max(0, t));
      const tx0 = cl(Math.floor((x0 - 1) / 256)), ty0 = cl(Math.floor((y0 - 1) / 256));   // a pixel either side: the
      const tx1 = cl(Math.floor((x1 + 1) / 256)), ty1 = cl(Math.floor((y1 + 1) / 256));   // bilinear neighbours
      const count = (tx1 - tx0 + 1) * (ty1 - ty0 + 1);
      if (count <= TILES_MAX || z === 4) return { z, tx0, ty0, tx1, ty1, count };
      z--;
    }
  }
  function tileUrl(z, x, y) { return TILE_URL + z + '/' + x + '/' + y + '.png'; }

  // Sample the grid from decoded tiles. rgba(tx, ty) returns that tile's 256x256 RGBA bytes, or null (no data: sea).
  function sample(a, p, rgba) {
    const out = new Uint16Array(a.w * a.h), n = 256 * Math.pow(2, p.z);
    const hAt = (X, Y) => {                                                          // one pixel, metres
      X = Math.min(n - 1, Math.max(0, X)); Y = Math.min(n - 1, Math.max(0, Y));
      const tx = Math.floor(X / 256), ty = Math.floor(Y / 256), d = rgba(tx, ty);
      if (!d) return 0;
      const i = 4 * ((Y - ty * 256) * 256 + (X - tx * 256));
      return d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768;
    };
    for (let j = 0; j < a.h; j++) {
      const lat = a.north - j * (a.north - a.south) / (a.h - 1);
      const y = (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n - 0.5;   // pixel centres
      for (let i = 0; i < a.w; i++) {
        const lon = a.west + i * (a.east - a.west) / (a.w - 1);
        const x = (lon + 180) / 360 * n - 0.5;
        const X = Math.floor(x), Y = Math.floor(y), fx = x - X, fy = y - Y;
        const v = hAt(X, Y) * (1 - fx) * (1 - fy) + hAt(X + 1, Y) * fx * (1 - fy) + hAt(X, Y + 1) * (1 - fx) * fy + hAt(X + 1, Y + 1) * fx * fy;
        out[j * a.w + i] = Math.min(H_MAX, Math.max(0, Math.round(v)));             // sea and below sea level = 0
      }
    }
    return out;
  }

  function cleanName(s) {
    // "São Zürich" -> "Sao Zurich"; other scripts have no ASCII form and are dropped (the page then uses the default)
    s = String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ').replace(/[^\x20-\x7E]/g, '').replace(/ +/g, ' ').trim();
    return s.slice(0, NAME_MAX).trim();
  }
  function defaultName(lat, lon) {
    return 'Area ' + Math.abs(lat).toFixed(2) + (lat < 0 ? 'S ' : 'N ') + Math.abs(lon).toFixed(2) + (lon < 0 ? 'W' : 'E');
  }

  const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(c, b, from, to) {
    c = ~c >>> 0;
    for (let i = from; i < to; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8);
    return ~c >>> 0;
  }

  // Coordinates as people type or paste them. "38.66, -121.18" (Google Maps) or "38.66 -121.18" is a pair;
  // "46,5" is one number with a decimal comma, not 46 and 5.
  function parseNum(s) {
    s = String(s).trim().replace(/°/g, '');
    if (/^[-+]?\d+,\d+$/.test(s)) s = s.replace(',', '.');
    return /^[-+]?\d+(\.\d+)?$/.test(s) ? parseFloat(s) : NaN;
  }
  function parsePair(s) {
    const m = String(s).replace(/°/g, '').match(/^\s*([-+]?\d+(?:\.\d+)?)\s*(;|,\s+|\s+,?\s*|,(?=[-+]))\s*([-+]?\d+(?:\.\d+)?)\s*$/)
      || String(s).match(/^\s*([-+]?\d+\.\d+),([-+]?\d+\.\d+)\s*$/);    // "38.66,-121.18" with no space
    return m ? [parseFloat(m[1]), parseFloat(m[m.length - 1])] : null;
  }

  // PNG to RGBA without a canvas: some browsers add anti-fingerprinting noise to what a canvas reads back, and one
  // step of noise in red is 256 m of height. Handles what terrain tiles are (8-bit RGB or RGBA, not interlaced);
  // anything else throws and the page says so.
  async function decodePng(buf) {
    const b = new Uint8Array(buf), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const SIG = [137, 80, 78, 71, 13, 10, 26, 10];
    if (b.length < 33 || SIG.some((v, i) => b[i] !== v)) throw new Error('not a PNG');
    let p = 8, w = 0, h = 0, ct = -1, idat = [], len = 0;
    while (p + 8 <= b.length) {
      const n = dv.getUint32(p), type = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
      if (p + 12 + n > b.length) throw new Error('PNG cut short');
      const d = b.subarray(p + 8, p + 8 + n);
      if (type === 'IHDR') {
        if (n !== 13 || ct >= 0) throw new Error('bad PNG header');
        w = dv.getUint32(p + 8); h = dv.getUint32(p + 12); ct = d[9];
        if (w !== 256 || h !== 256 || d[8] !== 8 || (ct !== 2 && ct !== 6) || d[10] || d[11] || d[12]) throw new Error('unexpected tile format');
      } else if (type === 'IDAT') { idat.push(d); len += n; } else if (type === 'IEND') break;
      p += 12 + n;
    }
    if (ct < 0 || !len) throw new Error('PNG has no image');
    const z = new Uint8Array(len); let o = 0; for (const c of idat) { z.set(c, o); o += c.length; }
    const bpp = ct === 6 ? 4 : 3, stride = w * bpp, want = h * (stride + 1);
    // Inflate into a buffer of exactly the image's size: more data than that is refused, never buffered.
    const raw = new Uint8Array(want), rd = new Blob([z]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
    let got = 0;
    for (;;) {
      let r;
      try { r = await rd.read(); } catch (e) { throw new Error('bad PNG data'); }   // the browser's zlib error, in our words
      if (r.done) break;
      if (got + r.value.length > want) { rd.cancel().catch(() => {}); throw new Error('PNG has too much data'); }
      raw.set(r.value, got); got += r.value.length;
    }
    if (got < want) throw new Error('PNG cut short');
    const out = new Uint8Array(w * h * 4), prev = new Uint8Array(stride), cur = new Uint8Array(stride);
    for (let y = 0; y < h; y++) {
      const f = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
      for (let x = 0; x < stride; x++) {
        const a = x >= bpp ? cur[x - bpp] : 0, up = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
        let v = row[x];
        if (f === 1) v += a; else if (f === 2) v += up; else if (f === 3) v += (a + up) >> 1;
        else if (f === 4) { const pa = Math.abs(up - c), pb = Math.abs(a - c), pc = Math.abs(a + up - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
        else if (f !== 0) throw new Error('bad PNG filter');
        cur[x] = v & 255;
      }
      for (let x = 0; x < w; x++) { const i = 4 * (y * w + x); out[i] = cur[x * bpp]; out[i + 1] = cur[x * bpp + 1]; out[i + 2] = cur[x * bpp + 2]; out[i + 3] = 255; }
      prev.set(cur);
    }
    return out;
  }

  // The file: HXD2 header + grid, little-endian.
  function encode(a, grid, name) {
    name = cleanName(name);
    if (!name) throw new Error('empty name');
    if (grid.length !== a.w * a.h) throw new Error('grid size');
    if (a.w > GRID_MAX || a.h > GRID_MAX || a.w * a.h > PTS_MAX) throw new Error('grid too big for the Console');
    const b = new Uint8Array(HDR + grid.length * 2), v = new DataView(b.buffer);
    b.set([0x48, 0x58, 0x44, 0x32], 0);                                              // "HXD2"
    v.setUint16(4, a.w, true); v.setUint16(6, a.h, true);
    v.setFloat32(8, a.west, true); v.setFloat32(12, a.east, true); v.setFloat32(16, a.north, true); v.setFloat32(20, a.south, true);
    for (let i = 0; i < name.length; i++) b[24 + i] = name.charCodeAt(i);
    for (let i = 0; i < grid.length; i++) v.setUint16(HDR + 2 * i, grid[i], true);
    v.setUint32(56, crc32(crc32(0, b, 0, 56), b, HDR, b.length), true);
    return b;
  }

  root.HxTerrain = { area, plan, tileUrl, sample, encode, cleanName, defaultName, crc32, parseNum, parsePair, decodePng, SIZES, TILE_URL };
})(typeof window !== 'undefined' ? window : globalThis);
