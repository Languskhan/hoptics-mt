// Hoptics site: the firmware switch, the page themes and the interactive pieces.
// Every piece checks that its element is on the page, so one file serves the home page and the wiki.
(() => {
  'use strict';
  const d = document.documentElement;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const save = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* not kept: fine */ } };
  const swap = (fn) => (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches)
    ? document.startViewTransition(fn) : fn();
  const told = (what) => document.dispatchEvent(new CustomEvent('hoptics:look', { detail: what }));

  // ---------- firmware: Hoptics MT (Meshtastic) or Hoptics-MC (MeshCore) ----------
  const fwButtons = $$('[data-set-fw]');
  function setFw(fw, keep) {
    if (fw !== 'mt' && fw !== 'mc') return;
    (keep ? swap : (f) => f())(() => {
      d.dataset.fw = fw;
      fwButtons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.setFw === fw)));
      $$('.door[data-fw-door]').forEach(el => el.classList.toggle('on', el.dataset.fwDoor === fw));
    });
    if (keep) save('hoptics-fw', fw);
    told('fw');
  }
  fwButtons.forEach(b => b.addEventListener('click', () => setFw(b.dataset.setFw, true)));
  setFw(d.dataset.fw || 'mt', false);

  // ---------- the page's own look: four of the firmware's themes ----------
  const LOOKS = ['midnight', 'daylight', 'nightred', 'amber']; // Hoptics, E-paper, Night red, Amber CRT
  const lookButtons = $$('[data-set-theme]');
  function setTheme(t, keep) {
    if (!LOOKS.includes(t)) return;
    (keep ? swap : (f) => f())(() => {
      d.dataset.theme = t;
      lookButtons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.setTheme === t)));
      const meta = $('meta[name="theme-color"]');
      if (meta) meta.content = getComputedStyle(d).getPropertyValue('--bg').trim();
    });
    if (keep) save('hoptics-theme', t);
    told('theme');
  }
  lookButtons.forEach(b => b.addEventListener('click', () => setTheme(b.dataset.setTheme, true)));
  setTheme(d.dataset.theme || 'midnight', false);

  // ---------- the firmware's 15 themes: pick one, see the screens ----------
  const THEMES = {
    'hoptics': 'The default. Dark glass with bright accents.',
    'plain': 'Hoptics with nothing behind it. The least to draw.',
    '8bit': 'Green handheld-game screen with pixel letters.',
    'containment': 'Black steel, warning stripes and red light.',
    'terminal': 'Green text on black, like an old terminal.',
    'rainbow': 'Bright sky, clouds and a rainbow.',
    'waifu': 'Soft pinks and cherry blossom.',
    'fieldops': 'Olive and sand, for the field.',
    'bunker': 'Phosphor green, down in the bunker.',
    'bluffman': 'Yellow on night blue, over a radio mast.',
    'nightred': 'Red only and dim on purpose, to keep your night vision.',
    'ambercrt': 'Warm amber on black. Easy in a dim room.',
    'dracula': 'The well-known purple and grey code colours.',
    'waterfall': 'A spectrum waterfall in blues and yellow.',
    'epaper': 'Black on white. The one for full sun.',
  };
  const tabs = $$('[data-pick]');
  function pick(b) {
    const t = b.dataset.pick, title = b.textContent.trim();
    tabs.forEach(x => { x.setAttribute('aria-selected', String(x === b)); x.tabIndex = x === b ? 0 : -1; });
    $('#theme-name').textContent = title;
    $('#theme-use').textContent = THEMES[t];
    $$('img[data-screen]').forEach(img => {
      img.src = img.dataset.base + img.dataset.screen + '-' + t + '.webp';
      img.alt = img.dataset.label + ' screen, ' + title + ' theme';
    });
  }
  tabs.forEach((b, i) => {
    b.addEventListener('click', () => pick(b));
    b.addEventListener('keydown', e => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const n = tabs[(i + step + tabs.length) % tabs.length];
      pick(n); n.focus();
    });
  });
  if (tabs.length) pick(tabs[0]);

  // ---------- will this link work? signal, noise and spreading factor ----------
  // LoRa can decode below the noise. How far below depends on the spreading factor
  // (Semtech SX126x datasheet demodulator limits).
  const SF_LIMIT = { 7: -7.5, 8: -10, 9: -12.5, 10: -15, 11: -17.5, 12: -20 };
  const calc = $('#linkcalc');
  if (calc) {
    const rssi = $('#lc-rssi', calc), noise = $('#lc-noise', calc), sf = $('#lc-sf', calc);
    const show = () => {
      const r = +rssi.value, n = +noise.value, s = +sf.value;
      const snr = r - n, margin = snr - SF_LIMIT[s];
      $('#lc-rssi-v').textContent = r + ' dBm';
      $('#lc-noise-v').textContent = n + ' dBm';
      $('#lc-snr').textContent = (snr > 0 ? '+' : '') + snr.toFixed(0);
      $('#lc-margin').textContent = (margin > 0 ? '+' : '') + margin.toFixed(1) + ' dB of margin';
      $('#lc-pin').style.left = `calc(${Math.max(0, Math.min(100, (margin + 10) / 30 * 100))}% - 2px)`;
      let say, why;
      if (margin < 0) { say = 'Won\'t decode'; why = 'The signal is below what SF' + s + ' can pull out of the noise. Raise the antenna, shorten the path or quiet the noise.'; }
      else if (margin < 5) { say = 'On the edge'; why = 'Some packets get through, some don\'t. A little more height or a better antenna would make it dependable.'; }
      else if (margin < 10) { say = 'Workable'; why = 'It should get through most of the time. Weather and trees can still take a few dB away.'; }
      else { say = 'Solid link'; why = 'Plenty to spare. This one will carry traffic reliably.'; }
      if (n > -105) why += ' Your noise floor is high: something nearby is noisy. Moving the antenna away from electronics, or a filter, may help.';
      $('#lc-say').textContent = say; $('#lc-why').textContent = why;
    };
    [rssi, noise, sf].forEach(el => el.addEventListener('input', show));
    show();
  }

  // ---------- line of sight over sample terrain ----------
  const los = $('#los-tool');
  if (los) {
    const NS = 'http://www.w3.org/2000/svg';
    const el = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.append(e); return e; };
    const KM = 18, TOP = 900, F_GHZ = .915, K = 4 / 3;
    const elev = (x) => 60 + 330 * Math.exp(-(((x - 7) / 1.6) ** 2)) + 640 * Math.exp(-(((x - 14.5) / 2.2) ** 2)) + 15 * Math.sin(x * 3.1) + 8 * Math.sin(x * 7.7);
    const X = (km) => 50 + km / KM * 900, Y = (m) => 340 - m / TOP * 300;
    const svg = $('svg', los);
    const g = el('g', {}, svg);
    for (let m = 0; m <= TOP; m += 300) { el('line', { x1: 50, x2: 950, y1: Y(m), y2: Y(m), class: 'gridl' }, g); el('text', { x: 8, y: Y(m) + 4, class: 'lab' }, g).textContent = m + ' m'; }
    for (let k = 0; k <= KM; k += 3) el('text', { x: X(k) - 8, y: 366, class: 'lab' }, g).textContent = k + ' km';
    let pts = `M${X(0)},${Y(0)}`;
    for (let k = 0; k <= KM; k += .1) pts += ` L${X(k).toFixed(1)},${Y(elev(k)).toFixed(1)}`;
    el('path', { d: pts + ` L${X(KM)},${Y(0)} Z`, class: 'ground' }, g);
    const fz = el('path', { class: 'fz' }, svg), ray = el('line', { class: 'ray' }, svg), hit = el('circle', { r: 6, class: 'hit' }, svg);
    const mastA = el('line', { class: 'mast' }, svg), mastB = el('line', { class: 'mast' }, svg);
    const mk = (label) => { const c = el('circle', { r: 11, class: 'knob', tabindex: 0, role: 'slider', 'aria-label': label }, svg); return c; };
    const knobA = mk('Your antenna height'), knobB = mk('Ridge antenna: position and height');
    const s = { ax: .4, ah: 10, bx: 10.5, bh: 10 };
    const draw = () => {
      const D = s.bx - s.ax, ya = elev(s.ax) + s.ah, yb = elev(s.bx) + s.bh;
      let worst = Infinity, worstX = s.ax, upper = '', lower = '';
      for (let i = 1; i < 100; i++) {
        const x = s.ax + D * i / 100, d1 = x - s.ax, d2 = s.bx - x;
        const line = ya + (yb - ya) * i / 100;
        const bulge = d1 * d2 / (12.74 * K);
        const r = 17.32 * Math.sqrt(d1 * d2 / (F_GHZ * D));
        const ratio = (line - elev(x) - bulge) / r;
        if (ratio < worst) { worst = ratio; worstX = x; }
        upper += (i === 1 ? 'M' : 'L') + X(x).toFixed(1) + ',' + Y(line + r).toFixed(1);
        lower = 'L' + X(x).toFixed(1) + ',' + Y(line - r).toFixed(1) + lower;
      }
      fz.setAttribute('d', upper + lower.replace(/^L/, 'L') + 'Z');
      ray.setAttribute('x1', X(s.ax)); ray.setAttribute('y1', Y(ya)); ray.setAttribute('x2', X(s.bx)); ray.setAttribute('y2', Y(yb));
      mastA.setAttribute('x1', X(s.ax)); mastA.setAttribute('x2', X(s.ax)); mastA.setAttribute('y1', Y(elev(s.ax))); mastA.setAttribute('y2', Y(ya));
      mastB.setAttribute('x1', X(s.bx)); mastB.setAttribute('x2', X(s.bx)); mastB.setAttribute('y1', Y(elev(s.bx))); mastB.setAttribute('y2', Y(yb));
      knobA.setAttribute('cx', X(s.ax)); knobA.setAttribute('cy', Y(ya));
      knobB.setAttribute('cx', X(s.bx)); knobB.setAttribute('cy', Y(yb));
      knobA.setAttribute('aria-valuetext', s.ah + ' m mast');
      knobB.setAttribute('aria-valuetext', s.bx.toFixed(1) + ' km away, ' + s.bh + ' m mast');
      const blocked = worst < 0;
      los.classList.toggle('blocked', blocked);
      hit.style.display = blocked ? '' : 'none';
      const wl = elev(s.ax) + s.ah + (yb - ya) * (worstX - s.ax) / D;
      hit.setAttribute('cx', X(worstX)); hit.setAttribute('cy', Y(Math.min(wl, elev(worstX))));
      $('#los-say').textContent = blocked ? 'Blocked by terrain' : worst < .6 ? 'Clear, but tight' : 'Clear line of sight';
      $('#los-dist').textContent = D.toFixed(1) + ' km';
      $('#los-fz').textContent = blocked ? 'hill in the way' : Math.round(Math.min(worst, 1) * 100) + '% of the zone clear';
      $('#los-a').textContent = s.ah + ' m'; $('#los-b').textContent = s.bh + ' m';
    };
    const toWorld = (e) => { const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; const q = p.matrixTransform(svg.getScreenCTM().inverse()); return { km: (q.x - 50) / 900 * KM, m: (340 - q.y) / 300 * TOP }; };
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    let drag = null;
    [[knobA, 'a'], [knobB, 'b']].forEach(([k, w]) => {
      k.addEventListener('pointerdown', e => { drag = w; k.setPointerCapture(e.pointerId); });
      k.addEventListener('keydown', e => {
        const v = { ArrowUp: [0, 2], ArrowDown: [0, -2], ArrowLeft: [-.3, 0], ArrowRight: [.3, 0] }[e.key];
        if (!v) return; e.preventDefault();
        if (w === 'a') s.ah = clamp(s.ah + v[1], 2, 60);
        else { s.bh = clamp(s.bh + v[1], 2, 60); s.bx = clamp(s.bx + v[0], 2, KM - .2); }
        draw();
      });
    });
    svg.addEventListener('pointermove', e => {
      if (!drag) return;
      const w = toWorld(e);
      if (drag === 'a') s.ah = Math.round(clamp(w.m - elev(s.ax), 2, 60));
      else { s.bx = clamp(w.km, 2, KM - .2); s.bh = Math.round(clamp(w.m - elev(s.bx), 2, 60)); }
      draw();
    });
    svg.addEventListener('pointerup', () => { drag = null; });
    svg.addEventListener('pointercancel', () => { drag = null; });
    draw();
  }

  // ---------- tab groups: a section shows one of its parts at a time ----------
  // Without this script every part shows, one under another, so nothing is ever out of reach.
  const sets = $$('[data-tabset]').map(set => {
    const bar = $(':scope > [role="tablist"]', set);
    const tabs = $$(':scope > [role="tab"]', bar);
    const panels = tabs.map(t => document.getElementById(t.getAttribute('aria-controls')));
    const pick = (i, focus) => {
      tabs.forEach((t, k) => {
        const on = k === i;
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
        panels[k].toggleAttribute('data-on', on);
      });
      if (focus) tabs[i].focus();
    };
    tabs.forEach((t, i) => t.addEventListener('click', () => pick(i)));
    bar.addEventListener('keydown', e => {
      const i = tabs.indexOf(document.activeElement), n = tabs.length;
      const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: n - 1 }[e.key];
      if (i < 0 || to === undefined) return;
      e.preventDefault(); pick((to + n) % n, true);
    });
    pick(Math.max(0, panels.findIndex(p => p.hasAttribute('data-on'))));
    return { set, panels, pick };
  });
  // a link to a part (#g2, #fix, from this page or another) opens its tab and scrolls to it
  const openHash = () => {
    const id = location.hash.slice(1);
    if (!id) return;
    // a part only one firmware has: show that firmware, or the link lands on nothing (the visitor's own pick stays saved)
    const el = document.getElementById(id), only = el && el.closest('[data-only]');
    if (only && only.dataset.only !== d.dataset.fw) {
      setFw(only.dataset.only, false);
      requestAnimationFrame(() => el.scrollIntoView({ block: 'start' }));
    }
    for (const s of sets) {
      const i = s.panels.findIndex(p => p.id === id);
      if (i < 0) continue;
      s.pick(i);
      requestAnimationFrame(() => s.set.scrollIntoView({ block: 'start' }));
      return;
    }
  };
  window.addEventListener('hashchange', openHash);
  openHash();

  // ---------- fix my mesh: a symptom, the screen that shows why, what to do ----------
  const FIX = [
    { q: 'My messages don\'t get out',
      look: { mt: ['chat', 'Chat: the count under your message'], mc: ['chat-reach', 'Chat: the count under your message'] },
      means: { mt: 'No repeats heard means no radio near you passed it on. With MQTT on, "0 gw" means no gateway heard it either.',
               mc: 'No repeats means no repeater passed it on. With the live feed on, "0 obs" means no observer in the region heard it.' },
      fix: 'Check your region and preset match your local mesh: both have to be the same as everyone else\'s. Then check the antenna is screwed on, and try again from higher ground or a window.' },
    { q: 'I can\'t hear anyone',
      look: { mt: ['home', 'Home: nodes online and packets a minute'], mc: ['home', 'Home: nodes heard and packets a minute'] },
      means: { mt: 'Zero nodes and zero packets a minute means nothing is reaching your radio at all.', mc: 'Zero heard and zero packets a minute means nothing is reaching your radio at all.' },
      fix: 'Most often it\'s settings: a different region, preset or frequency from your mesh hears nothing. After that, the antenna. Ask your local group for their settings.' },
    { q: 'Reception got worse',
      look: { mt: ['stats', 'Stats: signal of recent packets'], mc: ['stat-noise', 'Stats: the noise floor'] },
      means: { mt: 'If the same neighbours now arrive weaker, something changed in the path or the antenna. If everything got worse at once, look for new noise nearby.',
               mc: 'A noise floor that climbed (say from -112 to -98 dBm) means something nearby is drowning out weak signals.' },
      fix: 'Switch nearby things off one at a time (solar chargers, power supplies, LED lights) and watch the graph. On Hoptics-MC, Site check says whether a filter would help.' },
    { q: 'My repeater keeps acting up',
      look: { mt: ['node', 'Node: its battery, signal and last heard'], mc: ['manage-status', 'Manage: its uptime, battery and noise floor'] },
      means: { mt: 'A battery that sinks every night, or a node that keeps going quiet, points to power. On your own Hoptics radio, a crash report screen also catches restart loops and power dips.',
               mc: 'Uptime that keeps going back to zero means it\'s restarting. Battery that sinks every night means the panel or battery is too small.' },
      fix: 'Most flaky repeaters are power problems: a bigger battery or panel, a shorter or thicker cable, or shade. Heat in a sealed box comes next.' },
    { q: 'The mesh feels slow and busy',
      look: { mt: ['stats', 'Stats: channel load, airtime and top talkers'], mc: ['live', 'Live: who is sending the most'] },
      means: { mt: 'High channel load means the air is full, so messages wait or collide. Top talkers shows who is using it.', mc: 'If one sender fills the Live list, it\'s using more than its share of the air.' },
      fix: 'Find the chatty node and slow it down: longer intervals for position, telemetry and adverts. If your whole mesh agrees, a faster preset frees up air time.' },
    { q: 'Did my new antenna help?',
      look: { mt: ['live', 'Live: the signal of each packet'], mc: ['live', 'Live: the signal of each packet'] },
      means: { mt: 'Compare the same distant node before and after. A few dB stronger is a real gain.', mc: 'Compare the same repeater before and after. A few dB stronger is a real gain.' },
      fix: 'Write down a few nodes\' signal before the swap and check them after. On Hoptics MT, the Reach logger on the web page saves your messages\' reach as a CSV you can compare.' },
  ];
  const fixer = $('#fixer');
  if (fixer) {
    const list = $('[role="tablist"]', fixer), panel = $('#fix-panel');
    let at = 0;
    const show = (i, focus) => {
      at = i;
      $$('[role="tab"]', list).forEach((t, k) => { t.setAttribute('aria-selected', String(k === i)); t.tabIndex = k === i ? 0 : -1; });
      if (focus) list.children[i].focus();
      const f = FIX[i], fw = d.dataset.fw === 'mc' ? 'mc' : 'mt', [file, where] = f.look[fw];
      const img = document.createElement('img');
      img.className = 'look' + (fw === 'mt' ? ' port' : ''); img.src = 'img/shots/' + fw + '/' + file + '.png'; img.alt = ''; img.loading = 'lazy';
      const h = document.createElement('h3'); h.textContent = f.q;
      const dl = document.createElement('dl');
      [['Look at', where], ['What it means', f.means[fw]], ['What to do', f.fix]].forEach(([t, v]) => {
        const dt = document.createElement('dt'), dd = document.createElement('dd');
        dt.textContent = t; dd.textContent = v; dl.append(dt, dd);
      });
      panel.replaceChildren(img, h, dl);
      panel.setAttribute('aria-labelledby', 'fix-tab-' + i);
    };
    list.replaceChildren(...FIX.map((f, i) => {
      const t = document.createElement('button');
      t.type = 'button'; t.setAttribute('role', 'tab'); t.id = 'fix-tab-' + i; t.setAttribute('aria-controls', 'fix-panel');
      t.textContent = f.q; t.addEventListener('click', () => show(i));
      return t;
    }));
    list.addEventListener('keydown', e => {
      const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (!step) return; e.preventDefault(); show((at + step + FIX.length) % FIX.length, true);
    });
    document.addEventListener('hoptics:look', () => show(at));
    show(0);
  }

  // ---------- wiki: click a screenshot to see it full size ----------
  const shots = document.querySelectorAll('.entry img');
  if (shots.length && window.HTMLDialogElement) {
    const dlg = document.createElement('dialog'), big = document.createElement('img');
    dlg.className = 'zoom'; dlg.setAttribute('aria-label', 'Screenshot, full size'); dlg.append(big); document.body.append(dlg);
    const open = s => { big.src = s.currentSrc || s.src; big.alt = s.alt; big.style.imageRendering = getComputedStyle(s).imageRendering; dlg.showModal(); };
    shots.forEach(s => {
      s.tabIndex = 0; s.setAttribute('role', 'button'); s.title = 'Click to see full size';
      s.addEventListener('click', () => open(s));
      s.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(s); } });
    });
    dlg.addEventListener('click', () => dlg.close());
  }

  // ---------- wiki: search, and the contents follow your reading ----------
  const q = $('#wiki-q');
  if (q) {
    const entries = $$('.doc .entry'), parts = $$('.doc .part'), links = $$('#toc a');
    const shown = (el) => el.offsetParent !== null || getComputedStyle(el).display !== 'none';
    const filter = () => {
      const words = q.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
      let any = false;
      entries.forEach(e => {
        const hit = !words.length || words.every(w => e.innerText.toLowerCase().includes(w));
        e.toggleAttribute('data-hide', !hit);
        if (hit && shown(e)) any = true;
      });
      parts.forEach(p => { // a section label stays only if an entry under it is still showing
        let n = p.nextElementSibling, keep = false;
        while (n && !n.classList.contains('part')) { if (n.classList.contains('entry') && !n.hasAttribute('data-hide') && shown(n)) keep = true; n = n.nextElementSibling; }
        p.toggleAttribute('data-hide', !keep);
      });
      links.forEach(a => { const t = document.getElementById(a.hash.slice(1)); a.toggleAttribute('data-hide', !!t && t.hasAttribute('data-hide')); });
      $$('#toc h2').forEach(h => { // a contents heading stays only if a link under it does
        let n = h.nextElementSibling, keep = false;
        while (n && n.tagName !== 'H2') { if (!n.hasAttribute('data-hide') && getComputedStyle(n).display !== 'none') keep = true; n = n.nextElementSibling; }
        h.toggleAttribute('data-hide', !keep);
      });
      $('#nohit').toggleAttribute('data-hide', any);
    };
    q.addEventListener('input', filter);
    document.addEventListener('hoptics:look', filter);
    const io = new IntersectionObserver(es => es.forEach(e => {
      if (!e.isIntersecting) return;
      links.forEach(a => a.classList.toggle('here', a.hash === '#' + e.target.id));
    }), { rootMargin: '-20% 0px -70% 0px' });
    entries.forEach(e => io.observe(e));
    filter();
  }
})();
