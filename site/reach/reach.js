// Hoptics Reach, step by step: a simulation with a made-up mesh and made-up data.
// The rules it plays by are MeshCore's and Hoptics Scope's (reachlib.js): flood packets are passed on once by each
// repeater, which adds its path code; adverts stop at 8 hops (flood_max_advert, MeshCore 1.16+); observers report
// what they hear; Reach decodes path codes, marks shared ones as guesses and counts only what it was told.
// No network, no storage, no innerHTML: everything is built with DOM calls from the fixed data below.
(() => {
  'use strict';
  const root = document.getElementById('rx-sim');
  if (!root) return;

  // ---------- radio facts ----------
  const SF = 8;
  const SNR_LIMIT = { 7: -7.5, 8: -10, 9: -12.5, 10: -15, 11: -17.5, 12: -20 };  // Semtech SX1262, as in Scope
  const LIMIT = SNR_LIMIT[SF], GOOD_DB = 10, FAIR_DB = 5, ADVERT_MAX = 8;
  const KM = 0.08;                                    // one map unit, in km
  const tone = (s) => s == null ? 'mute' : s - LIMIT >= GOOD_DB ? 'good' : s - LIMIT >= FAIR_DB ? 'warn' : 'bad';
  const word = (s) => s == null ? 'Unknown' : s - LIMIT >= 15 ? 'Excellent' : s - LIMIT >= GOOD_DB ? 'Good' : s - LIMIT >= FAIR_DB ? 'Fair' : 'Weak';
  const db = (s) => `${s > 0 ? '+' : s < 0 ? '−' : ''}${Math.abs(s).toFixed(1)} dB`;
  const num = (v) => String(v).replace('-', '−');
  const kmTxt = (k) => `${Math.round(k)} km (${Math.round(k * 0.621371)} mi)`;

  // ---------- the made-up mesh ----------
  // kind: me (your radio), rep (repeater), obs (observer: listens and uploads, never transmits), repobs (both),
  // comp (someone's companion: hears, never repeats or reports), new (a node to test). wait orders repeaters
  // that pass a packet on in the same round (MeshCore waits a short random time before repeating).
  const NODES = [
    { id: 'me', name: 'Your radio', kind: 'me', x: 120, y: 330 },
    { id: 'r1', name: 'Oak Hill', kind: 'rep', code: '4F', x: 235, y: 225, wait: 2 },
    { id: 'r2', name: 'Water Tower', kind: 'rep', code: '1C', x: 235, y: 445, wait: 1 },
    { id: 'r4', name: 'Grange Hall', kind: 'rep', code: 'A3', x: 95, y: 165, wait: 3 },
    { id: 'r3', name: 'Ridge North', kind: 'rep', code: '8B', x: 370, y: 140, wait: 1 },
    { id: 'r5', name: 'Pine Gap', kind: 'rep', code: '62', x: 355, y: 355, wait: 2 },
    { id: 'r6', name: 'Fire Lookout', kind: 'rep', code: 'D7', x: 470, y: 245, wait: 3 },
    { id: 'r7', name: 'Quarry', kind: 'rep', code: 'A3', x: 465, y: 480, wait: 2 },
    { id: 'r8', name: 'Mesa Top', kind: 'rep', code: '39', x: 575, y: 150, wait: 1 },
    { id: 'r9', name: 'Canyon Rim', kind: 'repobs', code: 'E5', x: 625, y: 315, wait: 1 },
    { id: 'r10', name: 'Lakeside', kind: 'rep', code: '0B', x: 715, y: 440, wait: 1 },
    { id: 'r11', name: 'Far Butte', kind: 'rep', code: '5A', x: 770, y: 265, wait: 1 },
    { id: 'r12', name: 'Eagle Pass', kind: 'rep', code: '27', x: 850, y: 140, wait: 1 },
    { id: 'r13', name: 'Coast Relay', kind: 'rep', code: 'C2', x: 915, y: 300, wait: 1 },
    { id: 'r14', name: 'Bay Point', kind: 'rep', code: '91', x: 925, y: 480, wait: 1 },
    { id: 'o3', name: 'Millbrook School', kind: 'obs', x: 62, y: 250, lab: 'b' },
    { id: 'o1', name: 'Hilltop Club', kind: 'obs', x: 455, y: 70 },
    { id: 'o2', name: 'Library Roof', kind: 'obs', x: 575, y: 545 },
    { id: 'o4', name: 'Harbor', kind: 'obs', x: 975, y: 95 },
    { id: 'c1', name: "Sam's handheld", kind: 'comp', x: 315, y: 530 },
    { id: 'c2', name: "Jo's car", kind: 'comp', x: 680, y: 75 },
    { id: 'hg', name: 'Hill garden', kind: 'new', x: 410, y: 290 },
    { id: 'bf', name: 'Basement flat', kind: 'new', x: 170, y: 405 },
    { id: 'vc', name: 'Valley cabin', kind: 'new', x: 40, y: 455 },
  ];
  const BY = Object.fromEntries(NODES.map((n) => [n.id, n]));
  // [a, b, how well b hears a, how well a hears b] in dB SNR; null = can't be read (a one-way link)
  const LINKS = [
    ['me', 'r2', -1.5, -3.0], ['me', 'r1', 7.25, 6.5], ['me', 'r4', 1.0, null], ['me', 'o3', 0.5, null],
    ['r1', 'r4', 1.5, 2.0], ['r1', 'r3', 3.5, 4.0], ['r1', 'r5', -2.0, -1.0], ['r1', 'o3', -1.0, null],
    ['r2', 'r5', 1.25, 0.5], ['r2', 'c1', -5.0, null],
    ['r3', 'r6', -3.25, 1.5], ['r3', 'o1', -1.5, null],
    ['r5', 'r6', -4.0, -3.5], ['r5', 'r7', 2.5, 2.0],
    ['r6', 'r8', 4.25, 3.5], ['r7', 'o2', -7.5, null],
    ['r8', 'r9', 4.0, 3.0], ['r8', 'o1', -6.0, null], ['r8', 'c2', -3.0, null],
    ['r9', 'r10', 2.5, 1.5], ['r10', 'o2', -2.0, null],
    ['r10', 'r11', 0.0, -0.5], ['r11', 'r12', 3.0, 2.25], ['r12', 'r13', -1.0, 0.5], ['r12', 'o4', 2.0, null],
    ['r13', 'r14', 1.75, 1.0],
    // test nodes
    ['hg', 'r5', 3.0, 2.5], ['hg', 'r6', 1.0, 0.25],
    ['bf', 'me', -8.0, -6.5], ['bf', 'r2', -8.5, -7.75],
  ];
  const hear = new Map();                                     // "a>b" -> how well b hears a
  for (const [a, b, ab, ba] of LINKS) { if (ab != null) hear.set(`${a}>${b}`, ab); if (ba != null) hear.set(`${b}>${a}`, ba); }
  const snrOf = (a, b) => hear.get(`${a}>${b}`) ?? null;
  const ears = (a) => NODES.filter((n) => n.id !== a && snrOf(a, n.id) != null);
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) * KM;
  const forwards = (n) => n.kind === 'rep' || n.kind === 'repobs';
  const reports = (n) => n.kind === 'obs' || n.kind === 'repobs';
  const isRep = (n) => forwards(n);

  // ---------- the flood: what really happens on the air ----------
  // Rounds: everyone who first heard the packet in round k passes it on in round k+1, in order of their wait.
  function flood(origin, advert) {
    const seen = new Set([origin]), rounds = [], reportsOut = [], echoes = [], heardAt = new Map();
    let txs = [{ id: origin, path: [] }];
    while (txs.length) {
      const round = [], next = [];
      for (const t of txs) {
        const from = BY[t.id], sent = from.id === origin ? [] : [...t.path, from.code];
        const rx = [];
        for (const n of ears(t.id)) {
          if (n.kind === 'new') continue;
          const s = snrOf(t.id, n.id), isNew = !seen.has(n.id);
          if (reports(n)) reportsOut.push({ o: n.id, s, p: sent, round: rounds.length });
          if (n.id === origin) { echoes.push({ id: t.id, s }); rx.push({ id: n.id, how: 'echo', s }); continue; }
          if (!isNew) { rx.push({ id: n.id, how: 'dup', s }); continue; }
          seen.add(n.id); heardAt.set(n.id, { round: rounds.length, path: sent, s });
          const limited = advert && sent.length >= ADVERT_MAX;   // MeshCore: hops >= flood_max_advert -> not passed on
          if (forwards(n) && !limited) next.push({ id: n.id, path: sent, wait: n.wait || 9 });
          rx.push({ id: n.id, how: limited && forwards(n) ? 'stop' : 'new', s });
        }
        round.push({ from: t.id, path: sent, rx });
      }
      rounds.push(round);
      txs = next.sort((a, b) => a.wait - b.wait);
    }
    return { origin, advert, rounds, reports: reportsOut, echoes, heardAt, seen };
  }

  // ---------- what Reach makes of it (Scope's reachlib.js follow(), on this map) ----------
  const look = (code) => NODES.filter((n) => isRep(n) && n.code === code);
  function follow(sim) {
    const reps = sim.reports, kids = new Map(), link = (a, b) => { if (!kids.has(a)) kids.set(a, new Set()); kids.get(a).add(b); };
    for (const r of reps) r.p.forEach((h, i) => link(i ? r.p[i - 1] : '', h));
    const hops = [], by = new Map(), queue = [['', 0, null]], o = BY[sim.origin];
    while (queue.length) {
      const [code, d, up] = queue.shift();
      for (const k of kids.get(code) || []) {
        if (by.has(k)) continue;
        const list = look(k), near = up ? BY[up.id] : o;
        const best = list.length > 1 ? [...list].sort((a, b) => dist(near, a) - dist(near, b))[0] : list[0];
        const n = { code: k, d: d + 1, up, id: best.id, guess: list.length !== 1, also: list.filter((x) => x !== best).map((x) => x.name) };
        by.set(k, n); hops.push(n); queue.push([k, d + 1, n]);
      }
    }
    const obs = new Map();
    for (const r of reps) {
      let x = obs.get(r.o);
      if (!x) { x = { id: r.o, path: null, direct: false, snr: null, n: 0, last: null }; obs.set(r.o, x); }
      x.n += 1;
      if (!x.path || r.p.length < x.path.length) { x.path = r.p; x.last = r.s; }
      if (!r.p.length) { x.direct = true; x.snr = Math.max(x.snr ?? -99, r.s); }
    }
    const observers = [...obs.values()];
    const first = hops.filter((n) => n.d === 1);
    const direct = [...first.map((n) => ({ id: n.id, guess: n.guess, snr: null })),
      ...observers.filter((x) => x.direct && !first.some((n) => n.id === x.id)).map((x) => ({ id: x.id, guess: false, snr: x.snr }))];
    const sureKm = [...observers.map((x) => dist(o, BY[x.id])), ...hops.filter((n) => !n.guess).map((n) => dist(o, BY[n.id]))];
    return { hops, by, observers, direct, first, depth: Math.max(0, ...hops.map((n) => n.d)), farKm: sureKm.length ? Math.max(...sureKm) : null };
  }
  // Scope's testVerdict(), word for word where it can be. local: how your radio heard the tested node, if it did.
  function verdict(f, local) {
    const tips = [], n = f.direct.length, limit = LIMIT, heard = n + (local && local.hops === 0 ? 1 : 0);
    if (!heard && !f.observers.length && !f.hops.length && !local) {
      return { tone: 'bad', title: 'Nobody heard it', tips: ['Check that its frequency, bandwidth and spreading factor match your mesh exactly. (Coding rate can differ.)', 'Make sure the antenna is on tight, and is made for your band.', 'Send a flood advert, not a zero-hop one, then test again.', 'It may still be getting out: only repeaters, and observers on your chosen server, can show up here.'] };
    }
    const best = Math.max(-99, local?.hops === 0 ? local.snr : -99, ...f.direct.map((d) => d.snr ?? -99));
    const near = best > -99 && best < limit + 3;
    if (near) tips.push(`The best direct signal was ${num(best.toFixed(1))} dB. SF${SF} stops working near ${num(limit)} dB, so there is little to spare. Move the antenna higher or outside.`);
    if (heard === 1) tips.push('Only one radio heard it directly. If that one goes down, this node is cut off. A higher or clearer antenna spot usually finds a second.');
    tips.push('It uses 1-byte path codes, which many repeaters share, so some names here are guesses. 2-byte codes make its routes clear (MeshCore 1.14 or newer), but repeaters older than 1.14 drop them, so check with your local group first.');
    const good = heard >= 3 && !near;
    return { tone: good ? 'good' : 'warn', title: good ? 'Working well' : heard >= 2 && !near ? 'Getting out' : heard ? 'Getting out, barely' : 'Heard, but not directly by anyone we can name', tips };
  }

  // ---------- small DOM helpers ----------
  const NS = 'http://www.w3.org/2000/svg';
  const s = (tag, attrs, parent, text) => { const e = document.createElementNS(NS, tag); for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; if (parent) parent.append(e); return e; };
  const h = (tag, attrs, ...kids) => {
    const e = document.createElement(tag);
    for (const k in attrs || {}) { const v = attrs[k]; if (v == null || v === false) continue; if (k === 'on') for (const ev in v) e.addEventListener(ev, v[ev]); else if (k === 'text') e.textContent = v; else e.setAttribute(k, v === true ? '' : v); }
    for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
    return e;
  };
  // "plain *bold* plain" -> nodes, so captions can stress names without any HTML parsing
  const rich = (t) => String(t).split('*').map((p, i) => i % 2 ? h('b', null, p) : p);
  const names = (ids) => { const a = ids.map((i) => BY[i].name); return a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`; };
  const nm = (id, start) => id === 'me' ? (start ? 'Your radio' : 'your radio') : BY[id].name;
  // rebuilding a panel must not drop keyboard focus: put it back on the button with the same data-k
  let wantFocus = null;                                                     // a button key to focus after the next rebuild
  const keep = (box, fn) => {
    const a = document.activeElement, inside = box.contains(a), k = wantFocus || a?.dataset?.k;
    wantFocus = null;
    fn();
    if (inside) (k && box.querySelector(`[data-k="${CSS.escape(k)}"]`) || box.querySelector('button'))?.focus();
  };
  const sig = (v) => h('span', { class: `sig t-${tone(v)}`, title: word(v) }, v == null ? '—' : `${db(v)} ${word(v)}`);

  // ---------- the map ----------
  const mapBox = document.getElementById('rx-map');
  const W = 1000, H = 600, SERVER = { x: 22, y: 520, w: 210, h: 58 };
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': 'Map of a made-up mesh', focusable: 'false' });
  mapBox.prepend(svg);
  const gBase = s('g', { 'aria-hidden': 'true' }, svg), gLive = s('g', { 'aria-hidden': 'true' }, svg), gNodes = s('g', null, svg), gTop = s('g', { 'aria-hidden': 'true' }, svg), gBadge = s('g', { 'aria-hidden': 'true' }, svg);
  (function base() {
    s('rect', { x: 0, y: 0, width: W, height: H, fill: 'transparent' }, gBase);
    // hills as wobbly rings, a river, a lake: decoration only
    const hill = (cx, cy, r, n) => { for (let k = 1; k <= n; k += 1) { const rr = r * k / n; let d = ''; for (let a = 0; a <= 64; a += 1) { const t = a / 64 * Math.PI * 2, w = rr * (1 + .12 * Math.sin(t * 3 + cx) + .07 * Math.sin(t * 5 + cy)); d += `${a ? 'L' : 'M'}${(cx + Math.cos(t) * w * 1.35).toFixed(1)} ${(cy + Math.sin(t) * w).toFixed(1)}`; } s('path', { d: `${d}Z`, class: 'm-terrain' }, gBase); } };
    hill(380, 120, 95, 5); hill(585, 140, 80, 4); hill(860, 120, 85, 4); hill(240, 210, 60, 3); hill(470, 245, 55, 3); hill(780, 265, 60, 3);
    s('path', { d: 'M520 0 C 500 120 560 200 540 300 S 470 420 520 600', class: 'm-river' }, gBase);
    s('path', { d: 'M760 500 c 40 -30 120 -20 140 10 s -40 70 -100 62 s -80 -40 -40 -72z', class: 'm-water' }, gBase);
    [['MILLBROOK', 150, 385], ['CEDAR BASIN', 300, 300], ['THE COAST', 880, 590]].forEach(([t, x, y]) => s('text', { x, y, class: 'm-place' }, gBase, t));
    const sc = s('g', { class: 'm-scale' }, gBase), x0 = 780, x1 = x0 + 10 / KM;
    s('line', { x1: x0, y1: 560, x2: x1, y2: 560 }, sc); s('line', { x1: x0, y1: 552, x2: x0, y2: 568 }, sc); s('line', { x1: x1, y1: 552, x2: x1, y2: 568 }, sc);
    s('text', { x: x0, y: 545 }, sc, '10 km');
    const b = s('g', { class: 'm-badge' }, gBadge); s('rect', { x: 14, y: 14, width: 286, height: 30, rx: 15 }, b); s('text', { x: 30, y: 34 }, b, 'SIMULATION · MADE-UP DATA');
  })();

  // pointer + keyboard picking on the map (Test a node, Trace a route)
  let pickable = null, onPick = null;
  const nodeEls = new Map();
  for (const n of NODES) {
    const g = s('g', { class: `m-node ${n.kind}`, transform: `translate(${n.x} ${n.y})`, 'data-id': n.id }, gNodes);
    s('circle', { r: 22, class: 'focus', fill: 'none', stroke: 'none' }, g);
    if (n.kind === 'me') s('circle', { r: 13, class: 'shape' }, g);
    else if (n.kind === 'rep') s('path', { d: 'M0 -13 L13 0 L0 13 L-13 0Z', class: 'shape' }, g);
    else if (n.kind === 'repobs') { s('path', { d: 'M0 -13 L13 0 L0 13 L-13 0Z', class: 'shape' }, g); s('circle', { r: 4.5, class: 'eye' }, g); }
    else if (n.kind === 'obs') { s('rect', { x: -11, y: -11, width: 22, height: 22, rx: 5, class: 'shape' }, g); s('circle', { r: 4.5, class: 'eye' }, g); }
    else if (n.kind === 'new') s('path', { d: 'M0 -12 L11 8 L-11 8Z', class: 'shape' }, g);
    else s('circle', { r: 7, class: 'shape' }, g);
    const right = n.x > 870, below = n.y < 90;
    if (n.lab === 'b') s('text', { x: -14, y: 34, class: 'lbl minor', 'text-anchor': 'start' }, g, n.name);
    else s('text', { x: right ? -18 : 18, y: below ? 30 : -12, class: `lbl${n.kind === 'comp' || n.kind === 'obs' ? ' minor' : ''}`, 'text-anchor': right ? 'end' : 'start' }, g, n.name);
    if (n.code) s('text', { x: right ? -18 : 18, y: below ? 48 : 6, class: 'code', 'text-anchor': right ? 'end' : 'start' }, g, n.code);
    const pick = () => { if (pickable && pickable(n) && onPick) onPick(n); };
    g.addEventListener('click', pick);
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); pick(); } });
    nodeEls.set(n.id, g);
  }
  const server = s('g', { class: 'm-server', 'aria-hidden': 'true' }, gNodes);
  s('rect', { x: SERVER.x, y: SERVER.y, width: SERVER.w, height: SERVER.h, rx: 10 }, server);
  s('text', { x: SERVER.x + 14, y: SERVER.y + 24 }, server, 'CoreScope server');
  s('text', { x: SERVER.x + 14, y: SERVER.y + 44, class: 's2' }, server, 'on the internet');
  const SP = { x: SERVER.x + SERVER.w / 2, y: SERVER.y };

  new ResizeObserver(() => { const w = svg.getBoundingClientRect().width; mapBox.classList.toggle('mid', w < 860); }).observe(svg);

  // ---------- drawing primitives, each at progress p (0..1) ----------
  const P = (id) => id === 'server' ? SP : BY[id];
  const ease = (t) => 1 - (1 - t) ** 3;
  function line(a, b, cls, p = 1) {
    const A = P(a), B = P(b), q = ease(Math.min(1, p));
    s('line', { x1: A.x, y1: A.y, x2: A.x + (B.x - A.x) * q, y2: A.y + (B.y - A.y) * q, class: cls }, gLive);
    return { A, B, q };
  }
  const dot = (A, B, q, cls) => { if (q > 0 && q < 1) s('circle', { cx: A.x + (B.x - A.x) * q, cy: A.y + (B.y - A.y) * q, r: 6, class: `m-dot ${cls || ''}` }, gLive); };
  function chip(x, y, txt, t) {
    const g = s('g', { class: `m-chip t-${t}` }, gTop), w = txt.length * 8.2 + 14, hh = 22;
    x = Math.max(w / 2 + 8, Math.min(W - w / 2 - 8, x));                   // keep it on the map
    s('rect', { x: x - w / 2, y: y - hh / 2, width: w, height: hh, rx: hh / 2 }, g); s('text', { x, y: y + 4.5, 'text-anchor': 'middle' }, g, txt);
  }
  const ring = (id, p) => { if (p <= 0 || p >= 1) return; const n = BY[id], r = 20 + ease(p) * 190; s('circle', { cx: n.x, cy: n.y, r, class: 'm-ring', opacity: (1 - p) * .9 }, gLive); };

  // ---------- steps ----------
  // A step: { title, text, acts: [...] , view?, out? }. Drawing is a pure function of (step, progress), so play,
  // pause, step, back and restart are all just "draw step i at p".
  const ACT = {
    tx(a, p, st) {
      ring(a.from, p);
      for (const r of a.rx) {
        const cls = r.how === 'echo' ? 'm-hop echo' : r.how === 'dup' ? 'm-hop dup' : r.how === 'stop' ? 'm-hop adv-stop' : 'm-hop';
        const { A, B, q } = line(a.from, r.id, cls, p);
        dot(A, B, q, r.how === 'echo' ? 'echo' : '');
        if (p >= 1 && r.how !== 'dup') { st.has.add(r.id); if (r.how === 'stop') st.stop.add(r.id); if (r.how === 'echo') st.echo.add(a.from); }
      }
      st.has.add(a.from); st.focus.add(a.from); a.rx.forEach((r) => r.how !== 'dup' && st.focus.add(r.id));
    },
    up(a, p, st) { for (const id of a.ids) { const { A, B, q } = line(id, 'server', 'm-up', p); dot(A, B, q, 'up'); st.focus.add(id); } if (p >= 1) st.server = true; },
    ans(a, p, st) { const { A, B, q } = line('server', a.to, 'm-ans', p); dot(A, B, q, 'ans'); st.server = true; st.focus.add(a.to); },
    leg(a, p, st) {
      // out and back run side by side: offset both from the same (sorted) direction so they never sit on top of each other
      const A0 = P(a.from), B0 = P(a.to), [U, V] = a.from < a.to ? [A0, B0] : [B0, A0], L = Math.hypot(V.x - U.x, V.y - U.y) || 1;
      const nx = -(V.y - U.y) / L, ny = (V.x - U.x) / L, sgn = a.back ? 1 : -1;
      const A = { x: A0.x + nx * 5 * sgn, y: A0.y + ny * 5 * sgn }, B = { x: B0.x + nx * 5 * sgn, y: B0.y + ny * 5 * sgn }, q = ease(Math.min(1, p));
      s('line', { x1: A.x, y1: A.y, x2: A.x + (B.x - A.x) * q, y2: A.y + (B.y - A.y) * q, class: `m-tr t-${a.snr == null ? 'miss' : tone(a.snr)}` }, gLive);
      dot(A, B, q, '');
      if (p >= 1 && a.snr != null) {                                     // chips on the side away from the labels (they sit right of nodes),
        const up = nx + ny < 0 ? 1 : -1;                                  // a third of the way from the sender, so out and back never meet
        st.chips.push([A0.x + (B0.x - A0.x) * .33 + nx * 26 * up, A0.y + (B0.y - A0.y) * .33 + ny * 26 * up, db(a.snr), tone(a.snr)]);
      }
      st.focus.add(a.from); st.focus.add(a.to); st.has.add(a.from); if (p >= 1 && a.snr != null) st.has.add(a.to);
    },
  };
  const state = () => ({ has: new Set(), stop: new Set(), echo: new Set(), focus: new Set(), chips: [], server: false });

  let tool = 'follow', steps = [], at = 0, prog = 1, playing = false, speed = 1, raf = 0, hold = 0, last = 0, compare = false;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');

  function draw() {
    gLive.replaceChildren(); gTop.replaceChildren();
    const st = state(), step = steps[at] || {};
    for (let k = 0; k <= at; k += 1) {
      const sp = steps[k]; if (!sp?.acts || (step.clean && k < at)) continue;
      const p = k < at ? 1 : prog;
      if (k < at) { const f = st.focus; st.focus = new Set(); sp.acts.forEach((a) => ACT[a.t](a, p, st)); st.focus = f; } else sp.acts.forEach((a) => ACT[a.t](a, p, st));
    }
    const view = step.view ? step.view(st) : null;               // a step may draw its own picture (Reach's answer)
    const show = view?.show || null, base = step.base || {};
    for (const n of NODES) {
      const g = nodeEls.get(n.id), on = (base.nodes || defaultNodes)(n);
      g.style.display = on ? '' : 'none';
      const cls = ['m-node', n.kind];
      if (show) { if (show.has(n.id) || n.id === step.origin) cls.push('has'); else cls.push('hidden'); }
      else if (st.has.has(n.id) || n.id === step.origin) cls.push('has');
      if (st.stop.has(n.id)) cls.push('stop');
      if (view?.never?.has(n.id) || step.never?.has(n.id)) cls.push('never');
      if (step.dim?.has(n.id)) cls.push('dim');
      if (step.sel?.includes(n.id)) cls.push('sel');
      const pk = pickable && pickable(n);
      if (pk) cls.push('pick');
      g.setAttribute('class', cls.join(' '));
      if (pk) { g.setAttribute('tabindex', '0'); g.setAttribute('role', 'button'); g.setAttribute('aria-label', pickLabel(n)); }
      else { g.removeAttribute('tabindex'); g.removeAttribute('role'); g.removeAttribute('aria-label'); }
      const key = st.focus.has(n.id) || n.id === 'me' || view?.key?.has(n.id) || step.key?.includes(n.id) || step.sel?.includes(n.id);
      const lbl = g.querySelector('.lbl'); lbl.classList.toggle('minor', !key && !(n.kind === 'rep' && !mapBox.classList.contains('mid')));
      const q = g.querySelector('.q'); if (q) q.remove();
      const o = g.querySelector('.ord'), oc = g.querySelector('.ordc'); if (o) o.remove(); if (oc) oc.remove();
      const hl = g.querySelector('.halo'); if (hl) hl.remove();
    }
    for (const id of st.echo) s('circle', { r: 20, class: 'halo' }, nodeEls.get(id));
    for (const id of step.halo || []) s('circle', { r: 20, class: 'halo' }, nodeEls.get(id));
    (step.order || []).forEach((id, i) => { const g = nodeEls.get(id), bx = BY[id].x > 870 ? 15 : -15; s('circle', { r: 10, cx: bx, cy: -15, class: 'ordc' }, g); s('text', { x: bx, y: -10.5, 'text-anchor': 'middle', class: 'ord' }, g, String(i + 1)); });
    if (view?.draw) view.draw();
    const fresh = lastCap !== `${tool}:${at}:${steps.id}`;
    if (fresh && mapBox.scrollWidth > mapBox.clientWidth + 4) {           // phones: keep the action in view
      const ids = step.key?.length ? step.key : st.focus.size ? [...st.focus] : view?.key ? [...view.key] : [];
      if (ids.length) { const k = svg.getBoundingClientRect().width / W, xs = ids.map((i) => BY[i].x); const lo = Math.max(0, Math.min(...xs) - 30) * k, hi = Math.min(W, Math.max(...xs) + 130) * k; mapBox.scrollTo({ left: hi - lo > mapBox.clientWidth ? lo : (lo + hi - mapBox.clientWidth) / 2, behavior: reduce.matches ? 'auto' : 'smooth' }); }
    }
    for (const c of st.chips) chip(...c);
    server.setAttribute('class', `m-server${st.server ? ' on' : ''}`);
    server.style.display = step.noServer ? 'none' : '';
    // base links, faint, so people can see who could hear whom
    if (step.links !== false) {
      const frag = s('g', null);
      for (const [a, b, ab, ba] of LINKS) {
        if (!(base.nodes || defaultNodes)(BY[a]) || !(base.nodes || defaultNodes)(BY[b])) continue;
        const one = (ab == null) !== (ba == null) && isRep(BY[a]) && isRep(BY[b]) || (a === 'me' && b === 'r4');
        s('line', { x1: BY[a].x, y1: BY[a].y, x2: BY[b].x, y2: BY[b].y, class: `m-link${one ? ' oneway' : ''}` }, frag);
      }
      gLive.prepend(frag);
    }
    caption();
  }
  const defaultNodes = (n) => n.kind !== 'new';
  let pickLabel = (n) => n.name;

  // ---------- the panel ----------
  const capBox = document.getElementById('rx-cap'), outBox = document.getElementById('rx-out'), pickBox = document.getElementById('rx-pick');
  const count = document.getElementById('rx-count');
  let lastCap = -1;
  function caption() {
    const st = steps[at];
    if (lastCap !== `${tool}:${at}:${steps.id}`) {
      lastCap = `${tool}:${at}:${steps.id}`;
      capBox.replaceChildren(h('p', { class: 'stepno' }, at ? `Step ${at} of ${steps.length - 1}` : 'Ready'), h('h3', null, st.title), ...[].concat(st.text).map((t) => h('p', null, rich(t))));
      keep(outBox, () => outBox.replaceChildren(...(st.out ? [].concat(st.out()).flat(2).filter(Boolean) : [])));
      if (tool === 'trace' && pickBox.dataset.at !== String(at > 0)) { pickBox.dataset.at = String(at > 0); tracePick(); }
    }
    count.textContent = `${at} / ${steps.length - 1}`;
    btn.play.textContent = playing ? '⏸' : '▶'; btn.play.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    btn.back.disabled = at === 0; btn.step.disabled = at >= steps.length - 1 && prog >= 1; btn.restart.disabled = at === 0 && !playing;
    btn.play.disabled = at >= steps.length - 1 && prog >= 1;
  }

  // ---------- playback ----------
  const btn = { send: document.getElementById('rx-send'), play: document.getElementById('rx-play'), back: document.getElementById('rx-back'), step: document.getElementById('rx-step'), restart: document.getElementById('rx-restart') };
  const ANIM = 1500;
  const readTime = (i) => { const t = [].concat(steps[i]?.text || '').join(' ').length; return Math.min(9000, 1600 + t * 32); };
  function tick(now) {
    raf = 0;
    const dt = Math.min(100, now - (last || now)); last = now;
    if (prog < 1) { prog = reduce.matches ? 1 : Math.min(1, prog + dt * speed / ANIM); if (prog >= 1) hold = 0; }
    else if (playing) { hold += dt * speed; if (hold >= readTime(at)) { if (at < steps.length - 1) { at += 1; prog = 0; hold = 0; } else playing = false; } }
    draw();
    if (prog < 1 || playing) raf = requestAnimationFrame(tick);
  }
  const run = () => { if (!raf) { last = 0; raf = requestAnimationFrame(tick); } };
  function go(i, animate) { at = Math.max(0, Math.min(steps.length - 1, i)); prog = animate && !reduce.matches ? 0 : 1; hold = 0; draw(); if (animate) run(); }
  function play() {
    if (at >= steps.length - 1 && prog >= 1) return;
    playing = true; if (at === 0) { at = 1; prog = 0; } hold = prog >= 1 ? readTime(at) * .6 : 0; draw(); run();
  }
  const pause = () => { playing = false; draw(); };
  btn.play.addEventListener('click', () => (playing ? pause() : play()));
  btn.step.addEventListener('click', () => { playing = false; if (prog < 1) { prog = 1; draw(); } else go(at + 1, true); });
  btn.back.addEventListener('click', () => { playing = false; go(at - 1, false); });
  btn.restart.addEventListener('click', () => { playing = false; go(0, false); });
  btn.send.addEventListener('click', () => send());
  document.querySelectorAll('.rx-speed button').forEach((b) => b.addEventListener('click', () => {
    speed = +b.dataset.speed; document.querySelectorAll('.rx-speed button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  }));
  root.addEventListener('keydown', (e) => {
    if (e.target.closest('input,textarea,select') || e.altKey || e.ctrlKey || e.metaKey) return;
    const onBtn = e.target.closest('button,[role="button"]');
    if (e.key === ' ' && !onBtn) { e.preventDefault(); playing ? pause() : play(); }
    else if (e.key === 'ArrowRight' && !e.target.closest('[role="tab"]')) { e.preventDefault(); btn.step.click(); }
    else if (e.key === 'ArrowLeft' && !e.target.closest('[role="tab"]')) { e.preventDefault(); if (at > 0) btn.back.click(); }
    else if (e.key === 'r' || e.key === 'R') { e.preventDefault(); btn.restart.click(); }
  });

  // ---------- tool 1: follow a packet ----------
  const HASH = '9C4E21B70A5F63D8';
  const hashTxt = (x) => x.match(/..../g).join(' ');
  const real = flood('me', false);
  const seenBy = (sim) => sim.reports;
  function roundSteps(sim, extra) {
    const out = [];
    sim.rounds.forEach((round, k) => {
      if (k === 0) return;
      const tx = round.map((t) => t.from), fresh = round.flatMap((t) => t.rx.filter((r) => r.how === 'new').map((r) => r.id));
      const stopped = round.flatMap((t) => t.rx.filter((r) => r.how === 'stop').map((r) => r.id));
      const heardObs = [...new Set(round.flatMap((t) => t.rx.filter((r) => reports(BY[r.id])).map((r) => r.id)))];
      const text = [`${names(tx)} ${tx.length > 1 ? 'pass' : 'passes'} it on${fresh.filter((i) => isRep(BY[i])).length ? `, and *${names(fresh.filter((i) => isRep(BY[i])))}* ${fresh.filter((i) => isRep(BY[i])).length > 1 ? 'hear' : 'hears'} it for the first time` : ''}.`];
      if (heardObs.length) text.push(`Observer${heardObs.length > 1 ? 's' : ''} *${names(heardObs)}* ${heardObs.length > 1 ? 'hear' : 'hears'} a copy.`);
      if (!fresh.length && !stopped.length) text.push('Everyone in range already has it, so the flood dies out here.');
      out.push({ title: `Hop ${k}: ${k === 1 ? 'the nearest repeaters pass it on' : stopped.length ? 'the advert stops spreading' : fresh.length ? 'it spreads' : 'the last repeat'}`, text: [...text, ...((extra && extra(k, round, fresh, stopped)) || [])], acts: round.map((t) => ({ t: 'tx', from: t.from, rx: t.rx })) });
    });
    return out;
  }
  function reachView(sim, f, opts = {}) {
    // Reach's picture: only what echoes and reports prove; guesses dashed with a ?
    return () => {
      const shown = new Set([sim.origin, ...f.hops.map((n) => n.id), ...f.observers.map((o) => o.id), ...sim.echoes.map((e) => e.id), ...(opts.extra || [])]);
      const key = new Set(shown);
      return {
        show: compare && opts.compare ? new Set([...shown, ...sim.seen]) : shown, key,
        never: compare && opts.compare ? new Set([...sim.seen].filter((id) => !shown.has(id))) : null,
        draw() {
          for (const n of f.hops) { const from = n.up ? n.up.id : sim.origin; line(from, n.id, `m-hop${n.guess ? ' guess' : ''}`); if (n.guess) s('text', { x: 14, y: 28, class: 'q' }, nodeEls.get(n.id), '?'); }
          for (const e of sim.echoes) line(e.id, sim.origin, 'm-hop echo');
          if (opts.local?.hops === 0) { line(sim.origin, 'me', 'm-heard'); chip(BY.me.x - 10, BY.me.y - 32, db(opts.local.snr), tone(opts.local.snr)); }
          for (const o of f.observers) {
            const end = o.path.length ? f.by.get(o.path.at(-1)).id : sim.origin;
            if (end !== o.id) line(end, o.id, 'm-heard');
            if (!o.direct) continue;
            const n = BY[o.id], v = o.snr; if (n.x < 120) chip(n.x, n.y - 30, db(v), tone(v)); else chip(n.x - 56, n.y, db(v), tone(v));
          }
          for (const e of sim.echoes) { const n = BY[e.id]; chip(n.x, n.y + 34, db(e.s), tone(e.s)); }
          for (const id of sim.echoes.map((e) => e.id)) s('circle', { r: 20, class: 'halo' }, nodeEls.get(id));
        },
      };
    };
  }
  function followOut(sim, f) {
    const sure = new Set([...f.hops.filter((n) => !n.guess).map((n) => n.id), ...sim.echoes.map((e) => e.id)]);
    const likely = f.hops.filter((n) => n.guess && !sure.has(n.id)), carried = new Set([...sure, ...likely.map((n) => n.id)]);
    const realReps = [...sim.seen].filter((id) => forwards(BY[id]) && sim.rounds.some((r) => r.some((t) => t.from === id))).length;
    const pathTxt = (p) => p.length ? p.map((c) => (f.by.get(c).guess ? `${c}?` : c)).join(' → ') : 'heard your radio directly';
    const toggle = h('button', { type: 'button', class: 'btn ghost', 'aria-pressed': String(compare), 'data-refocus': 'cmp', on: { click: () => { compare = !compare; lastCap = -1; draw(); outBox.querySelector('[data-refocus="cmp"]')?.focus(); } } }, compare ? 'Back to what Reach shows' : 'Compare with what really happened');
    return [
      h('h3', null, 'What Reach shows'),
      h('div', { class: 'rx-big' },
        h('div', null, h('b', null, String(carried.size)), h('span', null, 'repeaters carried it'), likely.length ? h('span', { class: 'nl' }, `(${likely.length} likely)`) : null),
        h('div', null, h('b', null, String(f.observers.length)), h('span', null, 'observers heard it')),
        h('div', null, h('b', null, f.farKm == null ? '—' : `${Math.round(f.farKm)} km`), h('span', null, f.farKm == null ? 'farthest' : `farthest (${Math.round(f.farKm * 0.621371)} mi)`)),
        h('div', null, h('b', null, String(Math.max(f.depth, ...f.observers.map((o) => o.path.length)))), h('span', null, 'most hops'))),
      h('h3', null, 'Echoes your radio heard'),
      sim.echoes.length ? h('ul', { class: 'rx-list' }, sim.echoes.map((e) => h('li', null, h('span', null, BY[e.id].name), sig(e.s)))) : h('p', { class: 'rx-fineprint' }, 'None. That\'s normal and doesn\'t mean it was lost.'),
      h('h3', { style: 'margin-top:12px' }, 'Who heard it'),
      h('ul', { class: 'rx-list' }, f.observers.map((o) => h('li', null, h('span', null, BY[o.id].name), o.direct ? sig(o.snr) : h('span', { class: 'sig t-mute' }, kmTxt(dist(BY[sim.origin], BY[o.id]))), h('small', { class: 'mono' }, pathTxt(o.path))))),
      h('p', { class: 'rx-fineprint' }, compare ? `Really: ${realReps} repeaters passed it on and ${[...sim.seen].filter((id) => BY[id].kind === 'comp').length} companions heard it. Dashed outlines are radios Reach could never know about.` : 'Every number is the least it did. Signal colours are judged for SF8: green is 10 dB or more above the −10 dB limit, amber 5 to 10, red under 5. Observers further along show their distance, because a signal is only known for a direct hearing.'),
      h('div', { class: 'rx-row' }, toggle),
    ];
  }
  function followSteps() {
    const sim = real, f = follow(sim), r0 = sim.rounds[0][0];
    const obs = [...new Set(sim.reports.map((r) => r.o))];
    const guess = f.hops.find((n) => n.guess);
    const st = [
      { title: 'A made-up mesh', origin: 'me', text: [`${NODES.filter((n) => n.kind !== 'new').length} radios: *your radio* (left), ${NODES.filter((n) => n.kind === 'rep').length} repeaters (diamonds), ${NODES.filter((n) => n.kind === 'obs').length} observers (squares with an eye), one that is both, and ${NODES.filter((n) => n.kind === 'comp').length} companions (small dots).`, 'Press *Send* to send a channel message and watch where it goes.'] },
      { title: 'Your radio sends a flood packet', origin: 'me', text: [`A channel message leaves your radio as a flood packet. Every packet has a hash, a short fingerprint. This one's is *${hashTxt(HASH)}* (made up).`, `*${names(r0.rx.map((r) => r.id))}* hear it directly.`], acts: [{ t: 'tx', from: 'me', rx: r0.rx }] },
      ...roundSteps(sim, (k, round) => {
        const x = [];
        if (k === 1) x.push('Each repeater adds its own *path code* (the first byte of its key) before sending it again.', `Your radio hears *${names(sim.echoes.map((e) => e.id))}* pass it on. Those are *echoes*: each one proves that repeater carried it.`, '*Grange Hall* passed it on too, but your radio can\'t hear Grange Hall, so there is no echo from it. No echo doesn\'t mean lost.');
        if (k === 2) x.push('A repeater passes each packet on only once and ignores copies it has already sent, so the flood doesn\'t bounce around for ever.');
        if (round.some((t) => t.rx.some((r) => BY[r.id].kind === 'comp'))) x.push(`*${names([...new Set(round.flatMap((t) => t.rx.filter((r) => BY[r.id].kind === 'comp').map((r) => r.id)))])}* ${'heard it too, but companions don\'t repeat or report, so Reach can never count them.'}`);
        if (round.some((t) => t.from === 'r9')) x.push('Canyon Rim is a repeater *and* an observer: it reports what it hears and passes it on.');
        return x;
      }).map((x) => ({ ...x, origin: 'me' })),
      { title: 'Observers report it', origin: 'me', text: [`Observers upload what they hear to a *CoreScope server*, with the path each copy came through and its signal. ${obs.length} observers heard this packet: *${names(obs)}*.`, 'Nothing reported Grange Hall, Coast Relay or Bay Point passing it on, so those parts of the trip leave no trace.'], acts: [{ t: 'up', ids: obs }] },
      { title: 'Reach asks the server', origin: 'me', text: ['Reach asks the server about this one hash only: which observers heard it, and through which path? The answer comes back.', 'Nothing is asked until you open Reach, and no server is set until you pick one, because the server sees your internet address and what you look up.'], acts: [{ t: 'ans', to: 'me' }] },
      { title: 'The paths are decoded', origin: 'me', text: [`Each path code is matched to a known repeater. *${guess.code}* fits both *${BY[guess.id].name}* and *${guess.also.join(', ')}*, so Reach picks the one nearest the step before and draws it dashed with a *?*.`, 'Here the guess happens to be right, but Reach can\'t be sure, so it says so.'], view: reachView(sim, f), links: false, clean: true },
      { title: 'What Reach shows', origin: 'me', text: ['Who carried it, who heard it, how far and how many hops, with each signal coloured for your spreading factor.', `*Every number is the least it did.* Really, all ${[...sim.seen].filter((id) => forwards(BY[id])).length} repeaters passed it on. Nothing reported Grange Hall, Coast Relay or Bay Point, and Quarry only shows as a guess.`], view: reachView(sim, f, { compare: true }), links: false, clean: true, out: () => followOut(sim, f) },
    ];
    return st;
  }

  // ---------- tool 2: test a node ----------
  const TESTS = [
    { id: 'me', blurb: 'Send one advert from your own radio.' },
    { id: 'hg', blurb: 'A new node in a garden on the hill.' },
    { id: 'bf', blurb: 'A new node indoors, low down.' },
    { id: 'vc', blurb: 'A new node down in the valley.' },
  ];
  let testId = 'me';
  const lastTest = new Map();
  function testSteps(ran) {
    const nodes = (n) => n.kind !== 'new' || n.id === testId;
    const intro = { title: 'Is this node getting out?', base: { nodes: () => true }, origin: testId, sel: [testId], text: ['Pick a node. For your own radio, press *Send one advert and listen*. For another node, press *Start listening*, then send one flood advert from it. Reach watches who picks it up.', 'In Reach it takes up to 2 minutes and sends at most one advert. Here it\'s sped up.'] };
    if (!ran) return [intro];
    const sim = flood(testId, true), f = follow(sim), node = BY[testId];
    const local = testId === 'me' ? null : sim.heardAt.has('me') ? { snr: sim.heardAt.get('me').s, hops: sim.heardAt.get('me').path.length } : null;
    const v = verdict(f, local), obs = [...new Set(sim.reports.map((r) => r.o))];
    const r0 = sim.rounds[0][0];
    const out = () => {
      const prev = lastTest.get(testId), line1 = `${f.direct.length + (local?.hops === 0 ? 1 : 0)} direct · ${f.hops.length} repeaters · ${obs.length} observers`;
      lastTest.set(testId, line1);
      return [h('div', { class: `verdict t-${v.tone}` }, h('b', null, v.title), h('p', null, `${node.name} · ${line1}`)),
        h('h3', null, 'Who heard it directly'),
        (f.direct.length || local?.hops === 0) ? h('ul', { class: 'rx-list' }, [...(local?.hops === 0 ? [h('li', null, h('span', null, 'Your radio'), sig(local.snr))] : []), ...f.direct.map((d) => h('li', null, h('span', null, `${BY[d.id].name}${d.guess ? ' (likely)' : ''}`), d.snr == null ? h('span', { class: 'sig t-mute', title: 'Known from a path code, so no signal reading' }, 'from path') : sig(d.snr)))]) : h('p', { class: 'rx-fineprint' }, 'Nobody we can name.'),
        h('h3', { style: 'margin-top:12px' }, 'What to try'), h('ul', { class: 'rx-tips' }, v.tips.map((t) => h('li', null, t))),
        h('p', { class: 'rx-fineprint' }, prev ? `Last test of this node: ${prev}. Change the antenna or the spot, test again, and the next answer says how much better or worse it did.` : 'Reach remembers each test in your browser, so after you change the antenna or the spot, test again and compare.')];
    };
    const stopNote = (k, round, fresh, stopped) => stopped.length ? [`*${names(stopped)}* heard it after ${ADVERT_MAX} repeaters and won't pass it on: MeshCore 1.16 and newer stops adverts at ${ADVERT_MAX} hops unless the owner changes it. ${NODES.filter((n) => isRep(n) && !sim.seen.has(n.id)).length ? `*${names(NODES.filter((n) => isRep(n) && !sim.seen.has(n.id)).map((n) => n.id))}* never hears this advert.` : ''}`, 'So an advert test shows *local reach*. Follow a channel message to see the full distance.'] : [];
    const st = [intro,
      { title: `${node.name} sends one flood advert`, base: { nodes }, origin: testId, text: r0.rx.length ? [`*${names(r0.rx.map((r) => r.id))}* hear it directly.`] : ['Nobody hears it. It was sent, but no radio in range could read it.'], acts: [{ t: 'tx', from: testId, rx: r0.rx }] },
      ...roundSteps(sim, stopNote).map((x) => ({ ...x, base: { nodes }, origin: testId })),
      { title: 'Observers report it', base: { nodes }, origin: testId, text: obs.length ? [`*${names(obs)}* upload what they heard to the CoreScope server.`] : ['No observer heard it, so there is nothing to upload.'], acts: obs.length ? [{ t: 'up', ids: obs }] : [] },
      { title: 'Reach asks, and decodes the paths', base: { nodes }, origin: testId, text: ['Reach asks the server about this advert\'s hash, then counts who heard it *directly*: the first repeater on each path, and any observer that heard it with no repeater in between.', local?.hops === 0 ? `Your radio heard it directly too, at *${db(local.snr)}*, so that counts.` : ''].filter(Boolean), acts: [{ t: 'ans', to: 'me' }], view: reachView(sim, f, { extra: local?.hops === 0 ? ['me'] : [], local }), links: false, clean: true },
      { title: `The verdict: ${v.title}`, base: { nodes }, origin: testId, clean: true, key: [testId, ...f.direct.map((d) => d.id), ...(local?.hops === 0 ? ['me'] : [])], text: [v.tone === 'good' ? 'Three or more radios heard it directly, with signal to spare.' : v.tone === 'bad' ? 'Nothing heard it, or nothing that could report it.' : v.title === 'Getting out' ? 'Two radios heard it directly. It works, and a third would make it sturdier.' : 'It got out, but only just. See the tips.', 'A test only proves what reported back, so a good answer is solid and a bad one is worth a second try.'], view: reachView(sim, f, { extra: local?.hops === 0 ? ['me'] : [], local }), links: false, out },
    ];
    return st;
  }
  function testPick() {
    keep(pickBox, () => pickBox.replaceChildren(h('h3', null, 'Pick a node to test'), h('div', { class: 'rx-opts', role: 'group', 'aria-label': 'Node to test' }, TESTS.map((t) => h('button', { type: 'button', class: 'rx-opt', 'data-k': `t-${t.id}`, 'aria-pressed': String(t.id === testId), on: { click: () => chooseTest(t.id) } }, h('b', null, BY[t.id].name), h('small', null, t.blurb))))));
  }
  function chooseTest(id) { testId = id; testPick(); load(testSteps(false)); btn.send.textContent = id === 'me' ? SEND.test : 'Start listening'; }

  // ---------- tool 3: who hears you ----------
  // made-up 3-day counts: they = times they heard you, we = times you heard them
  const LINKS3 = [
    { id: 'r1', they: 198, we: 212 }, { id: 'r2', they: 166, we: 141 }, { id: 'r4', they: 87, we: 0 }, { id: 'o3', they: 54, we: 0 },
  ];
  const oneWay = (l) => !(reports(BY[l.id]) && !l.we && l.they) && Math.max(l.we, l.they) >= 20 && Math.max(l.we, l.they) >= 5 * Math.max(1, Math.min(l.we, l.they));
  const quiet = (l) => reports(BY[l.id]) && !l.we && l.they;
  function linksOut(mark) {
    return [h('h3', null, 'Your radio, last 3 days'),
      h('div', { class: 'lk-h', 'aria-hidden': 'true' }, h('span', null, 'Heard you'), h('span', null, 'Node'), h('span', null, 'You heard')),
      LINKS3.map((l) => h('div', { class: 'lk', role: 'group', 'aria-label': `${BY[l.id].name}: heard you ${l.they} times, you heard it ${quiet(l) ? 'none, listening only' : `${l.we} times`}` },
        h('div', { class: 'l' }, String(l.they)),
        h('div', { class: `n${oneWay(l) ? ' odd' : ''}` }, BY[l.id].name, h('small', null, `${quiet(l) ? 'observer · ' : ''}${kmTxt(dist(BY.me, BY[l.id]))}`)),
        h('div', { class: 'r' }, quiet(l) ? h('span', { class: 'quiet' }, 'listening only') : String(l.we)))),
      h('p', { class: 'rx-fineprint' }, mark ? "Listening only: an observer that wasn't seen repeating anything in this time, so there's nothing to hear back. Orange: one side is heard at least five times more than the other. That's a place to look, not proof of a fault, because traffic doesn't flow evenly." : 'Numbers are made up. In Reach they cover the last 3 days (1 day when the server is slow).')];
  }
  function linkArrows(focus) {
    return () => ({ show: new Set(['me', ...LINKS3.map((l) => l.id)]), key: new Set(LINKS3.map((l) => l.id)), draw() {
      for (const l of LINKS3) {
        const A = BY.me, B = BY[l.id], dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy), nx = -dy / L * 6, ny = dx / L * 6;
        const odd = oneWay(l), cls = `m-arrow`, hl = !focus || focus.includes(l.id);
        const w = (n) => Math.max(1.5, Math.min(9, n / 22));
        if (l.they) s('line', { x1: A.x + nx, y1: A.y + ny, x2: B.x + nx - dx / L * 22, y2: B.y + ny - dy / L * 22, class: `${cls} they${odd ? ' odd' : ''}`, style: `stroke-width:${w(l.they)}px`, opacity: hl ? .95 : .25 }, gLive);
        if (l.we) s('line', { x1: B.x - nx, y1: B.y - ny, x2: A.x - nx + dx / L * 22, y2: A.y - ny + dy / L * 22, class: `${cls} we`, style: `stroke-width:${w(l.we)}px`, opacity: hl ? .95 : .25 }, gLive);
        if (focus && hl) { const lbl = `${l.they} / ${quiet(l) ? '—' : l.we}`; if (B.x < 80) chip(B.x, B.y - 32, lbl, odd ? 'warn' : 'c1'); else chip(B.x - 54, B.y, lbl, odd ? 'warn' : 'c1'); }
      }
    } });
  }
  function linksSteps() {
    return [
      { title: 'Who hears you, and who you hear', origin: 'me', text: ['Reach asks the server for the last 3 days of links with your radio, in both directions. This tool needs a server.', 'Press *Check* to look.'], noServer: false },
      { title: 'Links both ways', origin: 'me', text: ['Violet lines: how often each node heard *you*. Mint lines: how often *you* heard it. The thicker the line, the more often.', 'Oak Hill and Water Tower are solid both ways.'], view: linkArrows(), links: false, acts: [{ t: 'ans', to: 'me' }], out: () => linksOut(false) },
      { title: 'A one-way link', origin: 'me', text: ['*Grange Hall* heard you 87 times, but you never heard it (the chip shows heard you / you heard). One side is heard at least five times more than the other, so Reach marks it orange.', 'That\'s a place to look (a weak antenna on one end, or a noisy spot), not proof of a fault, because traffic doesn\'t flow evenly. It\'s also why you never get an echo from Grange Hall.'], view: linkArrows(['r4']), links: false, out: () => linksOut(true), key: ['r4'] },
      { title: 'Listening only', origin: 'me', text: ['*Millbrook School* is an observer. It heard you 54 times but was never seen repeating anything, so there\'s nothing to hear back from it. Reach says *listening only* instead of calling it one-way.'], view: linkArrows(['o3']), links: false, out: () => linksOut(true), key: ['o3'] },
    ];
  }

  // ---------- tool 4: sent log ----------
  const TXLOG = [
    { t: '21:14', what: 'Channel message', hash: HASH, echo: [['r1', 6.5], ['r2', -3.0]] },
    { t: '20:52', what: 'Flood advert', hash: '3A07D9E2C4F1186B', echo: [['r1', 6.0]] },
    { t: '19:30', what: 'Channel message', hash: 'E61B0C9F57A2D403', echo: [] },
    { t: '17:41', what: 'Channel message', hash: '5D92A4E80B3C71F6', echo: [['r2', -4.25]] },
  ];
  let logRow = -1;
  function logOut(row) {
    return [h('h3', null, 'Sent log'), h('table', { class: 'tx' }, h('caption', { class: 'sr' }, 'Flood packets your radio sent, and whose echo it heard'),
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Time'), h('th', { scope: 'col' }, 'Packet'), h('th', { scope: 'col' }, 'Echoes from'))),
      h('tbody', null, TXLOG.map((r, i) => h('tr', { class: i === row ? 'on' : null },
        h('td', { class: 'num' }, r.t),
        h('td', null, h('button', { type: 'button', 'data-k': `row-${i}`, 'aria-pressed': String(i === row), on: { click: () => { logRow = i; go(i + 1, true); } } }, r.what), h('br'), h('span', { class: 'mono', style: 'font-size:12px;color:var(--muted)' }, hashTxt(r.hash))),
        h('td', null, r.echo.length ? r.echo.map(([id, v]) => h('div', null, `${BY[id].name} `, sig(v))) : h('span', { class: 'none' }, 'no echo')))))),
      h('p', { class: 'rx-fineprint' }, 'It fills itself: every flood packet your radio sends. A packet sent along a set route (direct) doesn\'t list who carried it, so it isn\'t listed. No server needed.')];
  }
  function logSteps() {
    const view = (i) => () => ({ show: new Set(['me', ...TXLOG[i].echo.map((e) => e[0])]), key: new Set(TXLOG[i].echo.map((e) => e[0])), draw() { for (const [id, v] of TXLOG[i].echo) { line(id, 'me', 'm-hop echo'); s('circle', { r: 20, class: 'halo' }, nodeEls.get(id)); chip(BY[id].x + 30, BY[id].y + 30, db(v), tone(v)); } } });
    const rows = TXLOG.map((r, i) => ({ title: `${r.t} · ${r.what}`, origin: 'me', links: false, view: view(i), out: () => logOut(i),
      text: r.echo.length ? [`Your radio heard *${names(r.echo.map((e) => e[0]))}* pass it on.`, r.what === 'Flood advert' ? 'Only Oak Hill this time. Water Tower may have passed it on while your radio was busy, or you missed it.' : 'Tap a row to see it on the map.'] : ['*No echo.* That\'s normal and doesn\'t mean the packet was lost: the nearby repeaters may have passed it on while your radio couldn\'t hear them, or a farther one carried it.', 'To know for sure, follow the packet: observers may have heard it.'] }));
    return [{ title: 'Sent log', origin: 'me', text: ['Every flood packet your radio sends, and whose echo it heard for each one. There\'s nothing to do: it fills itself.', 'Press *Open the log* to step through it.'], out: () => logOut(-1) }, ...rows];
  }

  // ---------- tool 5: trace a route ----------
  let route = [];
  const thereAndBack = (ids) => [...ids, ...ids.slice(0, -1).reverse()];
  function traceSteps(ran) {
    const r = route.slice();
    const intro = { title: 'Trace a route', origin: 'me', order: r, sel: r, text: ['Pick up to 6 repeaters in order, on the map or below, then press *Send one trace*. One small packet goes along that exact route and back the same way, and every radio on it notes the signal it heard.', 'It transmits only when you press the button.'] };
    if (!ran || !route.length) return [intro];
    const hopsIds = ['me', ...thereAndBack(r), 'me'], legs = [];
    for (let i = 0; i < hopsIds.length - 1; i += 1) { const a = hopsIds[i], b = hopsIds[i + 1], v = snrOf(a, b); legs.push({ from: a, to: b, snr: v, back: i >= route.length }); if (v == null) break; }
    const failed = legs.at(-1).snr == null;
    const st = [intro];
    legs.forEach((l, i) => st.push({ title: `Leg ${i + 1} of ${hopsIds.length - 1}: ${BY[l.from].name} → ${BY[l.to].name}`, origin: 'me', order: r, links: false,
      text: l.snr == null ? [`*${nm(l.to, true)}* can't hear ${nm(l.from)}, so this step is lost.`, 'A trace isn\'t retried, so one lost packet ends it.'] : [`${nm(l.to, true)} hears ${nm(l.from)} at *${db(l.snr)}* (${word(l.snr)}) and ${l.to === 'me' ? 'notes it' : 'writes it into the packet'}.`, l.back && i === route.length ? 'Now it comes back the same way. The two directions often differ.' : ''].filter(Boolean),
      acts: legs.slice(0, i + 1).map((x, k) => ({ t: 'leg', ...x, _k: k })).slice(-1) }));
    const ok = legs.filter((l) => l.snr != null), weak = [...ok].sort((a, b) => a.snr - b.snr)[0];
    const out = () => failed ? [h('div', { class: 'verdict t-warn' }, h('b', null, 'It didn\'t come back'), h('p', null, `One step out of ${hopsIds.length - 1} was missed. A trace isn't retried, so one lost packet ends it.`)),
      h('ul', { class: 'rx-tips' }, ['Try once more: a single miss means little.', r.length > 1 ? `Then try ${BY[r[0]].name} alone, and add the others one at a time to find the weak step.` : `${BY[r[0]].name} may hear you while you can't hear it, or the other way round. Reach only sees that nothing came back.`, 'Some repeaters have repeating turned off.'].map((t) => h('li', null, t)))]
      : [h('h3', null, `The route works · there and back in ${(0.7 * legs.length + 0.4).toFixed(1)} s`),
        h('div', { class: `verdict t-${weak.snr - LIMIT < 3 ? 'warn' : 'good'}` }, h('b', null, `Weakest step: ${BY[weak.from].name} to ${BY[weak.to].name}`), h('p', null, `${db(weak.snr)}. SF${SF} stops working near ${num(LIMIT)} dB, so there ${weak.snr - LIMIT < 3 ? 'is little to spare' : `is ${Math.round(weak.snr - LIMIT)} dB to spare`}.`)),
        h('ul', { class: 'rx-list' }, legs.map((l) => h('li', { style: l === weak ? 'outline:2px solid var(--acc);outline-offset:-2px;border-radius:8px;padding-left:8px' : null }, h('span', null, `${BY[l.from].name} → ${BY[l.to].name}${l === weak ? ' (weakest)' : ''}`), sig(l.snr)))),
        h('p', { class: 'rx-fineprint' }, 'Each line is how well the second one heard the first. One trace is a snapshot, so run it a few times before moving an antenna. The time is made up.')];
    // the last step keeps every leg on the map and marks the weakest
    st.push({ title: failed ? 'It didn\'t come back' : 'The route works', origin: 'me', order: r, links: false, key: ['me', ...r], text: failed ? ['Reach only sees that nothing came back, not which step failed.', `*Really* (only the simulation knows this): it was lost between *${nm(legs.at(-1).from)}* and *${nm(legs.at(-1).to)}*. A link can work one way and not the other.`] : [`The weakest step is *${BY[weak.from].name} → ${BY[weak.to].name}* at *${db(weak.snr)}*. That's the one to fix first.`], out });
    // each leg step draws only its own leg; earlier legs persist because steps accumulate
    return st;
  }
  function tracePick() {
    const direct = NODES.filter((n) => isRep(n) && snrOf(n.id, 'me') != null);
    const chips = [h('span', { class: 'rx-chip c1' }, 'Your radio'), ...route.map((id, i) => h('button', { type: 'button', class: 'rx-chip', 'data-k': `rm-${i}`, 'aria-label': `Remove ${BY[id].name} from the route`, on: { click: () => { route.splice(i, 1); wantFocus = route.length ? `rm-${Math.min(i, route.length - 1)}` : 'try1'; traceChanged(); } } }, `→ ${BY[id].name} ×`)), route.length ? h('span', { class: 'rx-chip c1' }, '→ and back the same way') : null];
    keep(pickBox, () => pickBox.replaceChildren(...[h('h3', null, 'Your route'), h('div', { class: 'rx-route' }, chips),
      h('p', { class: 'rx-hint' }, route.length >= 6 ? 'Six repeaters is the most for one trace.' : route.length && at > 0 ? 'Press restart to change the route on the map.' : route.length ? 'Add the next one on the map, or send it.' : 'Repeaters you hear directly:'),
      route.length ? null : h('div', { class: 'rx-quick' }, direct.map((n) => h('button', { type: 'button', class: 'rx-chip', 'data-k': 'q', on: { click: () => { wantFocus = 'try1'; addHop(n); } } }, `+ ${n.name}`))),
      h('div', { class: 'rx-row' },
        h('button', { type: 'button', class: 'btn ghost', 'data-k': 'try1', on: { click: () => { route = ['r1', 'r3', 'r6']; traceChanged(); } } }, 'Try: Oak Hill → Ridge North → Fire Lookout'),
        h('button', { type: 'button', class: 'btn ghost', 'data-k': 'try2', on: { click: () => { route = ['r4']; traceChanged(); } } }, 'Try: Grange Hall'),
        route.length ? h('button', { type: 'button', class: 'btn ghost', 'data-k': 'clear', on: { click: () => { route = []; traceChanged(); } } }, 'Clear') : null),
      route.length && snrOf(route[0], 'me') == null ? h('p', { class: 'rx-hint' }, `Your radio hasn't heard ${BY[route[0]].name} directly, so the trip back may fail.`) : null].filter(Boolean)));
  }
  function addHop(n) { if (route.length >= 6 || route.at(-1) === n.id) return; route.push(n.id); traceChanged(); }
  function traceChanged() { tracePick(); load(traceSteps(false)); btn.send.disabled = !route.length; }

  // ---------- switching tools ----------
  const SEND = { follow: 'Send', test: 'Send one advert and listen', links: 'Check', log: 'Open the log', trace: 'Send one trace' };
  let uid = 0;
  function load(list) { steps = list; steps.id = (uid += 1); playing = false; at = 0; prog = 1; lastCap = -1; draw(); }
  function setTool(t, focus) {
    tool = t; compare = false;
    document.querySelectorAll('#rx-tabs [role="tab"]').forEach((b) => { const on = b.dataset.tool === t; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; if (on) root.setAttribute('aria-labelledby', b.id); if (on && focus) b.focus(); });
    btn.send.textContent = SEND[t]; btn.send.disabled = false;
    pickable = null; onPick = null; pickBox.replaceChildren();
    if (t === 'follow') load(followSteps());
    if (t === 'test') { btn.send.textContent = testId === 'me' ? SEND.test : 'Start listening'; pickable = (n) => n.kind === 'new' || n.id === 'me'; pickLabel = (n) => `Test ${n.name}`; onPick = (n) => chooseTest(n.id); testPick(); load(testSteps(false)); }
    if (t === 'links') load(linksSteps());
    if (t === 'log') load(logSteps());
    if (t === 'trace') { pickable = (n) => isRep(n) && at === 0; pickLabel = (n) => `Add ${n.name} to the route`; onPick = addHop; tracePick(); load(traceSteps(false)); btn.send.disabled = !route.length; }
  }
  function send() {
    if (tool === 'test') load(testSteps(true));
    else if (tool === 'trace') { if (!route.length) return; load(traceSteps(true)); }
    else { compare = false; go(0, false); }
    play();
  }
  const tabs = [...document.querySelectorAll('#rx-tabs [role="tab"]')];
  tabs.forEach((b, i) => {
    b.addEventListener('click', () => setTool(b.dataset.tool));
    b.addEventListener('keydown', (e) => {
      const k = { ArrowRight: 1, ArrowLeft: -1, Home: -99, End: 99 }[e.key]; if (!k) return;
      e.preventDefault(); const j = k === -99 ? 0 : k === 99 ? tabs.length - 1 : (i + k + tabs.length) % tabs.length; setTool(tabs[j].dataset.tool, true);
    });
  });

  // "Show me" buttons in The honest parts
  document.querySelectorAll('.rx-show').forEach((b) => b.addEventListener('click', () => {
    const w = b.dataset.show;
    if (w === 'advert') { testId = 'me'; setTool('test'); testPick(); load(testSteps(true)); const i = steps.findIndex((x) => [].concat(x.text).some((t) => /stops adverts/.test(t))); go(i < 0 ? 1 : i, true); }
    else { setTool('follow'); const i = w === 'echo' ? 2 : w === 'guess' ? steps.findIndex((x) => x.title === 'The paths are decoded') : steps.length - 1; if (w === 'least') compare = true; go(i, true); }
    document.getElementById('rx-tabs').scrollIntoView({ behavior: reduce.matches ? 'auto' : 'smooth', block: 'start' });
  }));

  // map key
  const legend = document.getElementById('rx-legend');
  const key = (draw, label) => { const sv = s('svg', { width: 26, height: 26, viewBox: '-13 -13 26 26', 'aria-hidden': 'true' }); const g = s('g', { class: 'm-node' }, sv); draw(g); return h('li', null, sv, label); };
  legend.replaceChildren(
    key((g) => { g.classList.add('me'); s('circle', { r: 9, class: 'shape' }, g); }, 'Your radio'),
    key((g) => { g.classList.add('rep'); s('path', { d: 'M0 -10 L10 0 L0 10 L-10 0Z', class: 'shape' }, g); }, 'Repeater'),
    key((g) => { g.classList.add('obs'); s('rect', { x: -9, y: -9, width: 18, height: 18, rx: 4, class: 'shape' }, g); s('circle', { r: 3.5, class: 'eye' }, g); }, 'Observer'),
    key((g) => { g.classList.add('comp'); s('circle', { r: 6, class: 'shape' }, g); }, 'Companion (never counted)'),
    key((g) => { s('line', { x1: -12, y1: 0, x2: 12, y2: 0, class: 'm-hop echo' }, g); }, 'Echo'),
    key((g) => { s('line', { x1: -12, y1: 0, x2: 12, y2: 0, class: 'm-hop guess' }, g); }, 'Likely guess (?)'),
    key((g) => { s('line', { x1: -12, y1: 0, x2: 12, y2: 0, class: 'm-up' }, g); }, 'Report to the server'),
    key((g) => { g.classList.add('rep', 'stop'); s('path', { d: 'M0 -10 L10 0 L0 10 L-10 0Z', class: 'shape' }, g); }, 'Advert stopped (8-hop limit)'),
    h('li', null, h('span', { class: 'sw good' }), `0 dB and up: green`), h('li', null, h('span', { class: 'sw warn' }), '−5 to 0 dB: amber'), h('li', null, h('span', { class: 'sw bad' }), `below −5 dB: red (SF${SF} reads down to ${num(LIMIT)} dB)`),
  );

  reduce.addEventListener?.('change', () => { if (reduce.matches) { prog = 1; draw(); } });
  setTool('follow');
})();
