// Holo Terrain maker page: reads the form, downloads the elevation tiles, builds terrain.hxd (terrain-core.js) and
// offers it as a download with a shaded preview. Everything happens in the browser; nothing is uploaded.
'use strict';
(() => {
  const T = window.HxTerrain, $ = (id) => document.getElementById(id);
  if (!T) return;
  const lat = $('tlat'), lon = $('tlon'), size = $('tsize'), name = $('tname'), make = $('tmake'), geo = $('tgeo');
  const status = $('tstatus'), result = $('tresult'), dl = $('tdl'), prev = $('tprev');
  let busy = false, url = null, ctrl = null, run = 0, wanted = 150, sizeNote = false;

  for (const km of T.SIZES) {
    const o = document.createElement('option'); o.value = String(km);
    o.textContent = km + ' km across' + (km === 150 ? ' (like the built-in map)' : '');
    if (km === 150) o.selected = true;
    size.appendChild(o);
  }
  const say = (msg, bad) => { status.textContent = msg; status.classList.toggle('bad', !!bad); sizeNote = false; };   // any new message replaces the size note
  const fitSizes = () => {                                            // grey out sizes too wide for this latitude
    const la = T.parseNum(lat.value);
    for (const o of size.options) o.disabled = Number.isFinite(la) && !!T.area(la, 0, parseInt(o.value, 10)).err && Math.abs(la) <= 80;
    // the size the visitor picked, or the biggest that fits below it; back to their pick when it fits again
    const ok = [...size.options].filter((o) => !o.disabled && parseInt(o.value, 10) <= wanted).pop()
      || [...size.options].find((o) => !o.disabled);
    if (ok && ok.value !== size.value) {
      ok.selected = true;
      if (busy) return;                                               // don't talk over a running download
      if (parseInt(ok.value, 10) < wanted) { say('Area size set to ' + ok.value + ' km: bigger areas are too wide this far from the equator.'); sizeNote = true; }
      else if (sizeNote) { say(''); sizeNote = false; }
    }
  };

  lat.addEventListener('input', fitSizes);
  size.addEventListener('change', () => { wanted = parseInt(size.value, 10); });

  // "38.66, -121.18" (as Google Maps copies it) in either box fills both: at once when pasted, or on leaving the box
  // when typed (splitting while typing would cut "-121" short).
  const split = (t) => { const m = T.parsePair(t); if (m) { lat.value = String(m[0]); lon.value = String(m[1]); } return !!m; };
  for (const box of [lat, lon]) {
    box.addEventListener('paste', (e) => {
      if (split(e.clipboardData ? e.clipboardData.getData('text') : '')) { e.preventDefault(); fitSizes(); }
    });
    box.addEventListener('change', () => { split(box.value); fitSizes(); });
  }

  geo.addEventListener('click', () => {
    if (!navigator.geolocation) { say('This browser can\'t share a location. Type the numbers in instead.', true); return; }
    say('Asking the browser for your location…');
    navigator.geolocation.getCurrentPosition((p) => {
      lat.value = p.coords.latitude.toFixed(4); lon.value = p.coords.longitude.toFixed(4); fitSizes();
      say('Location filled in. Move it to the middle of your mesh if you like, then make the file.');
    }, () => say('No location from the browser. Type the numbers in instead.', true), { timeout: 15000, maximumAge: 600000 });
  });

  async function tile(z, x, y, signal) {
    let last;
    for (let k = 0; k < 3; k++) {                                     // a dropped connection gets two more tries
      try {
        const r = await fetch(T.tileUrl(z, x, y), { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return await T.decodePng(await r.arrayBuffer());              // exact bytes: no canvas, no colour or noise changes
      } catch (e) {
        if (signal.aborted || /PNG|format|filter/.test(e.message)) throw e;   // a bad tile won't fix itself on retry
        last = e; await new Promise((ok) => setTimeout(ok, 600 * (k + 1)));
      }
    }
    throw last;
  }

  function preview(a, grid, lo, hi) {                                 // hillshade, light from the north-west
    const S = 480, g = prev.getContext('2d'), img = g.createImageData(S, S), sc = Math.min(S / a.w, S / a.h);
    const ow = Math.round(a.w * sc), oh = Math.round(a.h * sc), ox = (S - ow) >> 1, oy = (S - oh) >> 1;
    const span = Math.max(1, hi - lo), cellM = a.cell * 1000;
    for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
      const i = Math.min(a.w - 2, Math.floor(x / sc)), j = Math.min(a.h - 2, Math.floor(y / sc));
      const h = grid[j * a.w + i], dx = (grid[j * a.w + i + 1] - h) / cellM, dy = (grid[(j + 1) * a.w + i] - h) / cellM;
      const shade = Math.max(0, Math.min(1, .62 - (dx + dy) * 6)), t = (h - lo) / span;
      const o = 4 * ((y + oy) * S + x + ox);
      img.data[o] = 20 + 90 * t * shade + 40 * shade; img.data[o + 1] = 40 + 150 * shade + 30 * t; img.data[o + 2] = 90 + 150 * shade; img.data[o + 3] = 255;
    }
    g.fillStyle = '#05080e'; g.fillRect(0, 0, S, S); g.putImageData(img, 0, 0);
    g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 1.5;               // the middle you picked
    g.beginPath(); g.moveTo(S / 2 - 9, S / 2); g.lineTo(S / 2 + 9, S / 2); g.moveTo(S / 2, S / 2 - 9); g.lineTo(S / 2, S / 2 + 9); g.stroke();
  }

  make.addEventListener('click', async () => {
    if (busy) { if (ctrl) ctrl.abort(); return; }
    if (typeof DecompressionStream !== 'function') { say('This browser is too old for the terrain maker. Try a current Chrome, Edge, Firefox or Safari.', true); return; }
    split(lat.value) || split(lon.value);
    const la = T.parseNum(lat.value), lo = T.parseNum(lon.value), km = parseInt(size.value, 10);
    if (!Number.isFinite(la) || !Number.isFinite(lo)) { say('Put in a latitude and longitude as numbers, like 38.66 and -121.18.', true); return; }
    const a = T.area(la, lo, km);
    if (a.err) { say(a.err, true); return; }
    const nm = T.cleanName(name.value) || T.defaultName(la, lo);
    const p = T.plan(a);
    const me = ++run, ac = new AbortController();                      // this run's own signal: an older run can't talk over it
    busy = true; ctrl = ac; make.textContent = 'Stop'; result.hidden = true;
    const live = (msg, bad) => { if (me === run && !ac.signal.aborted) say(msg, bad); };
    if (url) { URL.revokeObjectURL(url); url = null; }
    const tiles = new Map(), jobs = [];
    for (let ty = p.ty0; ty <= p.ty1; ty++) for (let tx = p.tx0; tx <= p.tx1; tx++) jobs.push([tx, ty]);
    let done = 0;
    say('Downloading elevation (' + p.count + ' tiles)…');
    try {
      const worker = async () => {
        while (jobs.length && !ac.signal.aborted) {
          const [tx, ty] = jobs.shift();
          tiles.set(tx + ',' + ty, await tile(p.z, tx, ty, ac.signal));
          done++;
          if (done === p.count || Math.floor(done * 4 / p.count) !== Math.floor((done - 1) * 4 / p.count))   // every quarter
            live('Downloading elevation: ' + Math.round(done * 100 / p.count) + '%');
        }
      };
      await Promise.all([0, 1, 2, 3, 4, 5].map(worker));
      live('Building the grid…');
      await new Promise((ok) => setTimeout(ok, 20));
      if (ac.signal.aborted) throw new Error('stopped');
      const grid = T.sample(a, p, (tx, ty) => { const d = tiles.get(tx + ',' + ty); if (!d) throw new Error('missing tile'); return d; });
      let mn = 65535, mx = 0; for (const v of grid) { if (v < mn) mn = v; if (v > mx) mx = v; }
      const bytes = T.encode(a, grid, nm);
      url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
      dl.href = url;
      $('rname').textContent = nm;
      const f = (v, p2, n2) => Math.abs(v).toFixed(3) + (v < 0 ? n2 : p2);
      $('rcover').textContent = f(a.south, 'N', 'S') + ' to ' + f(a.north, 'N', 'S') + ', ' + f(a.west, 'E', 'W') + ' to ' + f(a.east, 'E', 'W');
      $('rsize').textContent = Math.round(a.kx) + ' × ' + Math.round(a.ky) + ' km';
      $('rdetail').textContent = a.w + ' × ' + a.h + ' points, one every ' + Math.round(a.cell * 1000) + ' m';
      $('rheights').textContent = mn + ' m to ' + mx + ' m';
      $('rfile').textContent = (bytes.length / 1024).toFixed(0) + ' KB, from ' + p.count + ' tiles';
      preview(a, grid, mn, mx);
      result.hidden = false;
      say('Done. Download the file, then put it on the Console (steps below).');
    } catch (e) {
      const stopped = ac.signal.aborted;
      ac.abort();                                                     // stop the other downloads of this run
      const fmt = e && /PNG|format|filter|tile|too big/.test(e.message);
      if (me === run) say(stopped ? 'Stopped.' : fmt ? 'The elevation data came back in a form this page can\'t read (' + e.message + '). Please report it on the Hoptics Discord.'
        : 'Couldn\'t download the elevation data (' + (e && e.message ? e.message : 'network error') + '). Check the connection and try again.', !stopped);
    } finally {
      if (me === run) { busy = false; ctrl = null; make.textContent = 'Make my terrain file'; }
    }
  });
})();
