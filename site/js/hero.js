// Hoptics hero: a message crossing a mesh over wireframe terrain, counted the way the firmware counts it.
// Hoptics-MC: only repeaters pass it on; the bubble reads "N repeats, M obs".
// Hoptics MT: every node rebroadcasts up to the hop limit; MQTT gateways upload copies: "N gw - H hops".
// Everything here is drawn from made-up sample data. Nothing is fetched.
(() => {
  'use strict';
  const cv = document.getElementById('mesh');
  if (!cv || !cv.getContext) return;
  const ctx = cv.getContext('2d');
  const root = document.documentElement;
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const out = {
    who: document.getElementById('ro-who'), bubble: document.getElementById('ro-bubble'),
    reach: document.getElementById('ro-reach'), note: document.getElementById('ro-note')
  };

  // ---- seeded random so the scene is the same every visit
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

  // ---- terrain height: a few ridges and some roughness, 0..1
  const height = (x, z) => {
    const r1 = Math.exp(-((x - .35) ** 2) / .05 - ((z - .55) ** 2) / .08);
    const r2 = .8 * Math.exp(-((x + .45) ** 2) / .07 - ((z - .75) ** 2) / .05);
    const r3 = .55 * Math.exp(-((x - .85) ** 2) / .03 - ((z - .25) ** 2) / .05);
    const n = .08 * Math.sin(x * 9 + z * 4) * Math.cos(z * 11 - x * 3) + .05 * Math.sin(x * 23 + z * 17);
    return Math.max(0, r1 + r2 + r3 + n + .1);
  };

  // ---- the mesh: you, repeaters on high ground, chat radios, and observers / gateways
  const NAMES = ['Ridge', 'Water tower', 'Fire lookout', 'Hilltop', 'Grain silo', 'Mesa', 'Bluff', 'Summit'];
  const nodes = [];
  const add = (x, z, kind, name) => nodes.push({ x, z, h: height(x, z), kind, name, obs: false, gw: false });
  add(.05, .16, 'you', 'You');
  // repeaters: best of a few random spots, so they sit on the ridges
  for (let i = 0; i < 8; i++) {
    let best = null;
    for (let k = 0; k < 40; k++) {
      const x = -.85 + rnd() * 1.8, z = .12 + rnd() * .82;
      if (nodes.some(n => Math.hypot(n.x - x, (n.z - z) * 1.6) < .28)) continue;
      const h = height(x, z);
      if (!best || h > best.h) best = { x, z, h };
    }
    if (best) add(best.x, best.z, 'rpt', NAMES[i]);
  }
  for (let i = 0; i < 9; i++) {
    const x = -.9 + rnd() * 1.85, z = .08 + rnd() * .86;
    if (nodes.some(n => Math.hypot(n.x - x, (n.z - z) * 1.6) < .17)) { i--; if (rnd() < .02) break; continue; }
    add(x, z, 'chat', '');
  }
  // observers (MeshCore) and MQTT gateways (Meshtastic) are different radios: mark some of each
  nodes.forEach((n, i) => {
    if (n.kind === 'you') return;
    if (n.kind === 'rpt' && i % 3 === 1) n.obs = true;
    if (n.kind === 'chat' && i % 4 === 2) n.obs = true;
    if (i % 2 === 0) n.gw = true;
  });
  // links: radios in range of each other (high ground reaches further)
  const near = nodes.map(() => []);
  nodes.forEach((a, i) => nodes.forEach((b, j) => {
    if (j <= i) return;
    const d = Math.hypot(a.x - b.x, (a.z - b.z) * 1.6);
    const reach = .34 + .22 * Math.min(a.h, b.h) + (a.kind === 'rpt' && b.kind === 'rpt' ? .12 : 0);
    if (d < reach) { near[i].push(j); near[j].push(i); }
  }));
  // your radio always reaches the two nearest repeaters, so every message goes somewhere
  nodes.map((n, j) => [j, Math.hypot(n.x - nodes[0].x, n.z - nodes[0].z)]).filter(([j]) => nodes[j].kind === 'rpt')
    .sort((a, b) => a[1] - b[1]).slice(0, 2).forEach(([j]) => { if (!near[0].includes(j)) { near[0].push(j); near[j].push(0); } });
  // and every radio can hear at least one other
  nodes.forEach((n, i) => { if (i && !near[i].length) { let b = 0, bd = 9; nodes.forEach((m, j) => { const dd = Math.hypot(n.x - m.x, n.z - m.z); if (j !== i && dd < bd) { bd = dd; b = j; } }); near[i].push(b); near[b].push(i); } });

  // ---- one message: who hears it, from whom, and when
  const HOP = 640;
  function flood(fw) {
    const at = new Map([[0, { t: 0, from: -1, hop: 0 }]]);
    const q = [0];
    while (q.length) {
      const i = q.shift(), me = at.get(i);
      const passes = i === 0 || (fw === 'mc' ? nodes[i].kind === 'rpt' : me.hop < 3);
      if (!passes) continue;
      for (const j of near[i]) {
        if (at.has(j)) continue;
        at.set(j, { t: me.t + HOP + ((j * 97) % 23) * 9, from: i, hop: me.hop + 1 });
        q.push(j);
      }
    }
    // what the sending radio would report
    let line;
    if (fw === 'mc') {
      const repeats = near[0].filter(j => nodes[j].kind === 'rpt').length;
      const obs = [...at.keys()].filter(j => nodes[j].obs).length;
      line = (n) => `${Math.min(repeats, n.rep)} repeats, ${n.obs} obs`;
      return { at, final: { rep: repeats, obs }, line, count: (j, s) => { if (nodes[j].kind === 'rpt' && at.get(j).from === 0) s.rep++; if (nodes[j].obs) s.obs++; } };
    }
    line = (n) => `${n.gw} gw - ${n.hops} hops`;
    return { at, line, count: (j, s) => { if (nodes[j].gw) { s.gw++; s.hops = Math.max(s.hops, at.get(j).hop - 1); } } };
  }
  const WORDS = ['radio check', 'at the trailhead', 'net starts in 5', 'anyone up on the ridge?', 'made it to camp'];

  // ---- drawing
  let W = 0, H = 0, dpr = 1, terrain = null, col = {};
  const proj = (x, z, h) => {
    const p = 1 / (1 + z * 2.3);
    if (W < 720) { // phones: the mesh fills the top of the hero, above the words
      const y0 = H * .05, y1 = H * .5;
      return [W * .5 + x * W * .95 * p, y0 + (y1 - y0) * p - h * H * .14 * p, p];
    }
    const y0 = H * .26;
    return [W * .66 + x * W * .6 * p, y0 + (H * 1.02 - y0) * p - h * H * .26 * p, p];
  };
  function readColors() {
    const s = getComputedStyle(root);
    col = { line: s.getPropertyValue('--terrain').trim() || '#22d3ee', acc: s.getPropertyValue('--acc').trim() || '#22d3ee',
      mint: s.getPropertyValue('--mint').trim(), text: s.getPropertyValue('--text').trim(), soft: s.getPropertyValue('--muted').trim(),
      bg: s.getPropertyValue('--bg').trim(), glow: parseFloat(s.getPropertyValue('--glow')) || .8 };
  }
  function drawTerrain() {
    terrain = document.createElement('canvas');
    terrain.width = W * dpr; terrain.height = H * dpr;
    const t = terrain.getContext('2d');
    t.scale(dpr, dpr);
    const COLS = 70, ROWS = 38;
    t.strokeStyle = col.line;
    for (let r = ROWS; r >= 0; r--) {
      const z = r / ROWS;
      t.globalAlpha = (.08 + .5 * (1 - z)) * (.4 + .6 * col.glow);
      t.lineWidth = .6 + (1 - z) * .7;
      t.beginPath();
      for (let c = 0; c <= COLS; c++) {
        const x = -1.25 + 2.5 * c / COLS;
        const [sx, sy] = proj(x, z, height(x, z));
        c ? t.lineTo(sx, sy) : t.moveTo(sx, sy);
      }
      t.stroke();
    }
    t.globalAlpha = .07 * (.4 + .6 * col.glow);
    for (let c = 0; c <= COLS; c += 2) {
      const x = -1.25 + 2.5 * c / COLS;
      t.beginPath();
      for (let r = 0; r <= ROWS; r++) {
        const z = r / ROWS, [sx, sy] = proj(x, z, height(x, z));
        r ? t.lineTo(sx, sy) : t.moveTo(sx, sy);
      }
      t.stroke();
    }
    t.globalAlpha = 1;
  }
  function resize() {
    const r = cv.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = r.width; H = r.height;
    cv.width = W * dpr; cv.height = H * dpr;
    readColors(); drawTerrain();
    nodes.forEach(n => { [n.sx, n.sy, n.p] = proj(n.x, n.z, n.h + .02); });
  }

  let msg = null, start = 0, wordI = 0;
  function newMessage(now) {
    const fw = root.dataset.fw === 'mc' ? 'mc' : 'mt';
    msg = flood(fw); msg.fw = fw; msg.state = { rep: 0, obs: 0, gw: 0, hops: 0 }; msg.seen = new Set([0]);
    msg.end = Math.max(...[...msg.at.values()].map(v => v.t));
    start = now;
    const text = WORDS[wordI++ % WORDS.length];
    out.bubble.textContent = text;
    out.who.textContent = fw === 'mc' ? 'Hoptics-MC · #public' : 'Hoptics MT · LongFast';
    out.note.textContent = fw === 'mc'
      ? 'Repeats: repeaters your radio heard pass it on. Obs: observers that heard it, from the live feed.'
      : 'gw: MQTT gateways that heard it and uploaded a copy. Hops: the farthest of them.';
    out.reach.textContent = fw === 'mc' ? 'sending…' : 'sending…';
    out.reach.classList.remove('done');
  }

  const ease = (u) => 1 - (1 - u) ** 3;
  function frame(now) {
    if (!msg) newMessage(now);
    const t = now - start;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(terrain, 0, 0, W, H);

    // faint links between radios in range
    ctx.lineWidth = 1;
    nodes.forEach((a, i) => near[i].forEach(j => {
      if (j < i) return;
      const b = nodes[j];
      ctx.strokeStyle = col.soft; ctx.globalAlpha = .18 * Math.min(a.p, b.p) + .05;
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    }));
    ctx.globalAlpha = 1;

    // the message, hop by hop
    for (const [j, v] of msg.at) {
      if (v.from < 0) continue;
      const a = nodes[v.from], b = nodes[j];
      const t0 = msg.at.get(v.from).t, u = Math.min(1, Math.max(0, (t - t0) / (v.t - t0)));
      if (u <= 0) continue;
      const mx = (a.sx + b.sx) / 2, my = Math.min(a.sy, b.sy) - 26 * Math.min(a.p, b.p) - 8;
      const e = ease(u);
      // trail
      ctx.strokeStyle = col.acc; ctx.lineWidth = 1.6; ctx.globalAlpha = .75;
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy);
      const steps = 18;
      for (let s = 1; s <= steps * e; s++) {
        const k = s / steps, x = (1 - k) ** 2 * a.sx + 2 * (1 - k) * k * mx + k * k * b.sx, y = (1 - k) ** 2 * a.sy + 2 * (1 - k) * k * my + k * k * b.sy;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
      if (u < 1) {
        const x = (1 - e) ** 2 * a.sx + 2 * (1 - e) * e * mx + e * e * b.sx, y = (1 - e) ** 2 * a.sy + 2 * (1 - e) * e * my + e * e * b.sy;
        ctx.globalAlpha = 1; ctx.fillStyle = col.text; ctx.shadowColor = col.acc; ctx.shadowBlur = 16 * col.glow;
        ctx.beginPath(); ctx.arc(x, y, 3, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
      } else if (!msg.seen.has(j)) {
        msg.seen.add(j); msg.count(j, msg.state);
        out.reach.textContent = msg.line(msg.state);
      }
    }
    ctx.globalAlpha = 1;

    // radios
    nodes.forEach((n, i) => {
      const v = msg.at.get(i), lit = v && t >= v.t, age = v ? t - v.t : -1;
      const r = (n.kind === 'rpt' ? 5.5 : n.kind === 'you' ? 6.5 : 3.6) * (.55 + .6 * n.p);
      if (lit && age < 1100) { // ring as it hears the message
        ctx.strokeStyle = col.acc; ctx.globalAlpha = (1 - age / 1100) * .9; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(n.sx, n.sy, r + age / 1100 * 30 * n.p + 2, 0, 7); ctx.stroke(); ctx.globalAlpha = 1;
      }
      ctx.fillStyle = lit || n.kind === 'you' ? col.acc : col.soft;
      ctx.shadowColor = col.acc; ctx.shadowBlur = lit ? 14 * col.glow : 0;
      ctx.beginPath();
      if (n.kind === 'rpt') { ctx.moveTo(n.sx, n.sy - r * 1.3); ctx.lineTo(n.sx + r, n.sy); ctx.lineTo(n.sx, n.sy + r * 1.3); ctx.lineTo(n.sx - r, n.sy); ctx.closePath(); }
      else ctx.arc(n.sx, n.sy, r, 0, 7);
      ctx.fill(); ctx.shadowBlur = 0;
      const tagged = msg.fw === 'mc' ? n.obs : n.gw;
      if (tagged) { ctx.strokeStyle = lit ? col.mint : col.soft; ctx.lineWidth = 1.2; ctx.strokeRect(n.sx - r - 4, n.sy - r - 4, 2 * r + 8, 2 * r + 8); }
      if (n.name && n.p > .42) {
        ctx.fillStyle = lit ? col.text : col.soft; ctx.globalAlpha = lit ? 1 : .7;
        ctx.font = `${n.kind === 'you' ? 600 : 400} ${Math.round(11 + 3 * n.p)}px Rubik, system-ui, sans-serif`;
        ctx.fillText(n.name, n.sx + r + 7, n.sy + 4); ctx.globalAlpha = 1;
      }
    });

    if (t > msg.end + 200 && !out.reach.classList.contains('done')) out.reach.classList.add('done');
    if (t > msg.end + 3400) msg = null;
  }

  // ---- run only while it's on screen, the tab is visible and motion is welcome
  let raf = 0, onScreen = true;
  const loop = (now) => { frame(now); raf = requestAnimationFrame(loop); };
  const play = () => {
    cancelAnimationFrame(raf); raf = 0;
    if (still.matches) { msg = null; frame(0); frame(1e6); return; } // one finished frame
    if (onScreen && !document.hidden) raf = requestAnimationFrame(loop);
  };
  new ResizeObserver(() => { resize(); if (!raf) play(); }).observe(cv);
  if ('IntersectionObserver' in window) new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; play(); }).observe(cv);
  document.addEventListener('visibilitychange', play);
  still.addEventListener('change', play);
  // theme or firmware switched: recolour, and start a new message counted the new way
  document.addEventListener('hoptics:look', () => { readColors(); drawTerrain(); msg = null; if (!raf) play(); });
})();
