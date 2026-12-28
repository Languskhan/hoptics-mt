// The Hoptics dashboard demo (the ThinkNode M7 page, also on the RC32, Station G2 and Heltec V4 dashboard builds):
// the real page (hoptics-mc m7/web/hoptics.html) with a made-up MeshCore observer answering it in this tab instead of
// a radio. Packets are real MeshCore packets built here (channel messages encrypted with the channel's key, so the
// page's own decoder reads them). Every node, name, message and number is invented, and nothing leaves the page.
// Reach answers come from a made-up CoreScope server (hoptics-mc hoptics/web/reach_demo.js, included below) at
// corescope.example, a name that can't belong to anyone.
// MIT licence.
"use strict";
/* Hoptics Reach: a made-up CoreScope server for the previews (not part of the firmware). It answers Reach's lookups in a
 * real server's shape, from the preview's own made-up nodes. MIT licence. */
// world: () => { me: { key (64 hex), name, lat, lon }, nodes: [{ key (64 hex), name, lat, lon, repeater }] }
const HxReachDemo = (world) => {
  const U = (s, n) => s.slice(0, n).toUpperCase(), adverts = [], types = new Map(), times = new Map();
  const reps = () => world().nodes.filter((n) => n.repeater && n.lat != null), far = (a, b) => Math.hypot((a.lon - b.lon) * 0.78, a.lat - b.lat);
  const watchers = () => { const m = world().me, r = reps().sort((a, b) => far(m, b) - far(m, a)); return [0.15, 0.4, 0.65, 0.85].map((f) => r[Math.floor(f * r.length)]).filter((x, i, l) => x && l.indexOf(x) === i); };
  const way = (to, seed) => { const m = world().me, d = far(m, to); return reps().filter((r) => r !== to && far(m, r) + far(r, to) < d * 1.18).sort((a, b) => far(m, a) - far(m, b)).filter((r, i) => (parseInt(r.key.slice(0, 2), 16) + seed + i) % 3).slice(0, 5); };
  const json = (x) => JSON.parse(JSON.stringify(x));
  return {
    sent(hash, type, at) { types.set(hash, type); times.set(hash, at); if (type === 4) adverts.unshift(hash); },
    async ask(kind, arg) {
      await new Promise((r) => setTimeout(r, kind === "links" ? 1200 : 250));
      const m = world().me, seed = parseInt(String(arg).slice(0, 2), 16) || 0;
      if (kind === "packet") { const t = types.get(arg) ?? 5; return json({ packets: [{ hash: arg, route_type: 1, payload_type: t, first_seen: new Date((times.get(arg) || Date.now() / 1000) * 1000).toISOString(), decoded_json: t === 4 ? JSON.stringify({ pubKey: m.key, name: m.name, lat: m.lat, lon: m.lon }) : "{}" }] }); }
      if (kind === "traces") return json({ traces: watchers().map((o, i) => ({ observer: o.key, observer_name: o.name, snr: [6.5, 1.25, -4.5, -9][i], rssi: -92 - i * 6, path_json: JSON.stringify(way(o, seed).map((r) => U(r.key, 4))) })) });
      if (kind === "hops") return json({ resolved: Object.fromEntries(String(arg).split(",").map((c) => [c, reps().filter((r) => U(r.key, c.length) === c)]).filter(([, l]) => l.length).map(([c, l]) => [c, { confidence: l.length === 1 ? "unique_prefix" : "ambiguous", candidates: l.map((r) => ({ name: r.name, pubkey: r.key, lat: r.lat, lon: r.lon })) }])) });
      if (kind === "observers") return json({ observers: watchers().map((o) => ({ id: o.key, name: o.name, lat: o.lat, lon: o.lon, iata: "DEMO" })) });
      if (kind === "adverts") return json({ packets: adverts.map((h) => ({ hash: h, decoded_json: JSON.stringify({ pubKey: m.key }) })) });
      if (kind === "find") return json({ nodes: world().nodes.filter((n) => n.name.toLowerCase().includes(String(arg).toLowerCase()) || n.key.startsWith(String(arg).toLowerCase())).slice(0, 8).map((n) => ({ public_key: n.key, name: n.name, role: n.repeater ? "repeater" : "companion", lat: n.lat, lon: n.lon })) });
      if (kind === "links") { const at = world().nodes.find((n) => n.key === arg) || m; return json({ links: reps().filter((r) => r.key !== arg).sort((a, b) => far(at, a) - far(at, b)).slice(0, 11).map((r, i) => ({ pubkey: r.key, name: r.name, lat: r.lat, lon: r.lon, we_hear: Math.round(420 / (1 + i * 0.7)), they_hear: i === 4 || i === 8 ? 0 : Math.round(390 / (1 + i * 0.8)) })), window: {} }); }
      return null;
    },
    async trace(codes) { await new Promise((r) => setTimeout(r, 2200)); return { snr: codes.map((c, i) => Math.round((9 - ((parseInt(c, 16) + i * 5) % 17)) * 4) / 4), back: 5.25 }; },
  };
};
(() => {
  // ---- a small seeded random, so the made-up mesh looks the same each visit
  let seed = 20261215;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  const bytes = (n) => { const b = new Uint8Array(n); for (let i = 0; i < n; i++) b[i] = ri(0, 255); return b; };
  const t0 = performance.now();
  const up0 = 3 * 86400 + 4 * 3600; // the observer has been up a few days
  const uptime = () => Math.floor(up0 + (performance.now() - t0) / 1000);
  const nowS = () => Math.floor(Date.now() / 1000);
  const C = { lat: 38.6730, lon: -121.2310 };

  // ---- the mesh: repeaters, companions, a room server and sensors around the foothills
  const nodes = [];
  const add = (name, type, dLat, dLon, hops) => {
    const pub = bytes(32); pub[0] = 0x10 + nodes.length * 9;
    nodes.push({ pub, id: hex(pub.subarray(0, 4)), name, type, hops, snr: hops ? 0 : ri(-40, 44) / 4, lat: C.lat + dLat, lon: C.lon + dLon, seen: nowS() - ri(30, 7200) });
  };
  [["Foothill Ridge RPT", 0.05, 0.12, 0], ["Folsom Lake RPT", -0.01, 0.08, 0], ["River City RPT", -0.09, -0.26, 1], ["Arden Tower", -0.07, -0.15, 0],
    ["Roseville North", 0.08, -0.06, 1], ["Cameron Peak", -0.0, 0.38, 2], ["Auburn Hill", 0.23, 0.15, 1], ["Placerville Grade", -0.0, 0.55, 2],
    ["Elk Grove South", -0.24, -0.18, 3], ["Rocklin Relay", 0.12, -0.02, 0]].forEach(([n, a, b, h]) => add(n, 2, a, b, h));
  [["Trail Pack", 0.03, 0.2, 1], ["Kayak Kit", -0.02, 0.1, 0], ["Garage Base", 0.01, -0.03, 0], ["Jeep Node", 0.1, 0.3, 2], ["Handheld K", -0.05, -0.08, 1],
    ["Office Desk", -0.06, -0.2, 2]].forEach(([n, a, b, h]) => add(n, 1, a, b, h));
  add("Mesh Chat Room", 3, -0.03, -0.12, 1); add("Weather Mast", 4, 0.06, 0.18, 1);
  const reps = nodes.filter((n) => n.type === 2);
  const nbrs = reps.filter((n) => n.hops === 0).map((n) => ({ id: n.id, snr: n.snr, heard: nowS() - ri(20, 600), advert: nowS() - ri(600, 7200) }));
  // which build's page: ?board= the dashboard's own board ids
  const BRD = { m7: ["Hoptics Demo M7", "Ethernet"], rc32: ["Hoptics Demo RC32", "WiFi"], stationg2: ["Hoptics Demo G2", "WiFi"],
    v4bare: ["Hoptics Demo V4", "WiFi"], v4r8bare: ["Hoptics Demo V4-R8", "WiFi"] };
  const askedBoard = new URLSearchParams(location.search).get("board");
  const board = Object.prototype.hasOwnProperty.call(BRD, askedBoard) ? askedBoard : "m7";
  const self = { name: BRD[board][0], id: hex(bytes(32)), board, role: "repeater", lat: C.lat, lon: C.lon, uptime: 0, psram: 6123456, version: "0.7.0 demo" };

  // ---- packets: [seq, t (uptime s), tx, type, route, hops, len, src, snr4, rssi, "hash", "path"]
  const pkts = [], raws = new Map();
  let seq = 0;
  const PUBLIC = "8b3387e9c5cdea6ac9e5edbaa115cd72";
  const lines = ["Good morning mesh! Signal check from the foothills", "Copy, hearing you 3 hops out", "New antenna is up, how am I getting out?",
    "Heard 14 repeaters overnight", "Meetup Saturday at the park, bring your nodes", "Solar repeater survived the storm", "Net check-in at 19:00",
    "Loud and clear from Folsom", "First time on the mesh, hello everyone", "Weather mast reading 12 mph gusts"];
  function grpRaw(from, text, hopsTaken, path, keyHex) {
    if (typeof SHA === "undefined" || typeof AES === "undefined") return null; // the page's crypto (its own script, after this one)
    const key = new Uint8Array((keyHex || PUBLIC).match(/../g).map((h) => parseInt(h, 16)));
    const secret = new Uint8Array(32); secret.set(key);
    const body = new TextEncoder().encode(`${from}: ${text}`);
    const pt = new Uint8Array(Math.ceil((5 + body.length) / 16) * 16);
    new DataView(pt.buffer).setUint32(0, nowS(), true); pt[4] = 0; pt.set(body, 5);
    const ct = AES.encryptECB(key, pt), mac = SHA.hmac(secret, ct);
    const hdr = (1 /* flood */) | (5 << 2); // GRP_TXT
    return Uint8Array.from([hdr, hopsTaken, ...path.slice(0, hopsTaken), SHA.sha256(key)[0], mac[0], mac[1], ...ct]);
  }
  function advertRaw(n, path) {
    const app = [0x80 | 0x10 | n.type]; const loc = new DataView(new ArrayBuffer(8));
    loc.setInt32(0, Math.round(n.lat * 1e6), true); loc.setInt32(4, Math.round(n.lon * 1e6), true);
    const ts = new DataView(new ArrayBuffer(4)); ts.setUint32(0, nowS(), true);
    return Uint8Array.from([1 | (4 << 2), path.length, ...path, ...n.pub, ...new Uint8Array(ts.buffer), ...bytes(64), ...app, ...new Uint8Array(loc.buffer), ...new TextEncoder().encode(n.name)]);
  }
  // MeshCore's packet hash (first 8 bytes of SHA-256 over the type and payload), as reach.js works it out
  function hashOf(raw) {
    if (typeof SHA === "undefined") return null;
    const type = (raw[0] >> 2) & 15, n = raw[1] & 63, size = (raw[1] >> 6) + 1, at = 2 + n * size;
    const head = type === 9 ? [type, raw[1], 0] : [type];
    return hex(SHA.sha256(Uint8Array.from([...head, ...raw.subarray(at)])).subarray(0, 8));
  }
  const flip4 = (h) => (h || "").slice(0, 8).match(/../g).reverse().join("");
  const reach = HxReachDemo(() => ({ me: { key: self.id, name: self.name, lat: self.lat, lon: self.lon },
    nodes: nodes.map((n) => ({ key: hex(n.pub), name: n.name, lat: n.lat, lon: n.lon, repeater: n.type === 2 || n.type === 3 })) }));
  // this node sends a flood: it goes out, and a few repeaters nearby are heard passing it on (its echoes)
  function sendOwn(raw, type) {
    const h = hashOf(raw), at = uptime();
    seq++;
    pkts.push([seq, at, 1, type, raw[0] & 3, 0, raw.length, raw[2], 0, 0, h ? flip4(h) : hex(bytes(4)), ""]);
    raws.set(seq, { raw: hex(raw), score: 0, air: Math.round(raw.length * 4.1) });
    if (!h) return;
    reach.sent(h, type, nowS());
    reps.filter((r) => r.hops === 0).slice(0, 3).forEach((r, i) => setTimeout(() => {
      const echo = Uint8Array.from([raw[0], 1, r.pub[0], ...raw.subarray(2)]);
      seq++;
      pkts.push([seq, uptime(), 0, type, raw[0] & 3, 1, echo.length, raw[2], Math.round((8 - i * 4) * 4), -78 - i * 9, flip4(h), hex(Uint8Array.of(r.pub[0]))]);
      raws.set(seq, { raw: hex(echo), score: 700 - i * 90, air: Math.round(echo.length * 4.1) });
    }, 1200 + i * 900));
  }
  const selfNode = () => ({ ...nodes[0], name: self.name, type: 2, lat: self.lat, lon: self.lon, pub: new Uint8Array(self.id.match(/../g).map((h) => parseInt(h, 16))) });
  function packet(tx) {
    const n = pick(nodes), type = tx ? 4 : pick([4, 5, 5, 2, 1, 3, 8, 9]);
    const hops = tx ? 0 : Math.max(0, n.hops + ri(0, 2));
    const path = []; for (let i = 0; i < hops; i++) path.push(pick(reps).pub[0]);
    let raw = null;
    if (type === 5) raw = grpRaw(n.name, pick(lines), hops, path);
    else if (type === 4) raw = advertRaw(tx ? { ...nodes[0], name: self.name, pub: new Uint8Array(self.id.match(/../g).map((h) => parseInt(h, 16))) } : n, path);
    if (!raw) raw = Uint8Array.from([(type === 1 || type === 2 || type === 8 ? 2 : 1) | (type << 2), hops, ...path, n.pub[0], pick(nodes).pub[0], ...bytes(ri(20, 60))]);
    seq++;
    const snr4 = tx ? 0 : (hops ? ri(-48, 30) : Math.round(n.snr * 4) + ri(-4, 4));
    const route = (raw[0] & 3);
    const src = type === 4 ? raw[2 + hops] : type === 5 ? raw[2 + hops] : raw[3 + hops];
    const h = hashOf(raw);
    pkts.push([seq, uptime(), tx ? 1 : 0, type, route, hops, raw.length, src, snr4, tx ? 0 : ri(-122, -70), h ? flip4(h) : hex(bytes(4)), hex(Uint8Array.from(path))]);
    raws.set(seq, { raw: hex(raw), score: tx ? 0 : ri(300, 990), air: Math.round(raw.length * 4.1) });
    if (pkts.length > 600) { const old = pkts.shift(); raws.delete(old[0]); }
    n.seen = nowS();
  }
  // the last hour so far (made on the page's first request, once its crypto has loaded), then a packet every second or two
  let primed = false;
  function prime() {
    if (primed) return;
    primed = true;
    for (let i = 0; i < 160; i++) packet(false);
    pkts.forEach((p, i) => { p[1] = Math.max(1, uptime() - (160 - i) * 20); });
    teamStart();
    // what this node sent lately, for Reach's Sent log and Follow a packet
    sendOwn(advertRaw(selfNode(), []), 4);
    { const raw = grpRaw(self.name, "Repeater check from the ridge, who hears this?", 0, []); if (raw) sendOwn(raw, 5); }
    const tickPackets = () => { packet(false); setTimeout(tickPackets, ri(900, 2600)); };
    setTimeout(tickPackets, 1500);
  }

  // ---- Chasqui: the made-up team "Ridge-7" of the Try page's demo radios (the same demo key), with its own command
  // post "Ridge Base". This page joins it the first time (the visitor can leave it and make their own on the Chasqui tab).
  const TEAM = Array.from({ length: 16 }, (_, i) => (0xc3 ^ (i * 41)) & 255), TEAMHEX = hex(TEAM);
  try { if (!localStorage.getItem("hx.chq")) localStorage.setItem("hx.chq", JSON.stringify({ name: "Ridge-7", key: TEAMHEX, own: false })); } catch (e) { /* no storage: the visitor joins by hand */ }
  const mates = [{ name: "Mara", lat: 38.7012, lon: -121.1805, dl: 0.00031, dn: -0.00022, st: "MOVE" }, { name: "Tomas", lat: 38.6781, lon: -121.2053, dl: -0.00012, dn: 0.00027, st: "OK" },
    { name: "Ana", lat: 38.6892, lon: -121.1624, dl: 0.00018, dn: 0.00015, st: "MOVE" }, { name: "Kai", lat: 38.6635, lon: -121.1881, dl: 0.00008, dn: -0.0003, st: "RALLY" }];
  const ll = (m) => m.lat.toFixed(5) + "," + m.lon.toFixed(5);
  function teamLine(from, text, hops, tx) {
    const path = []; for (let i = 0; i < hops; i++) path.push(pick(reps).pub[0]);
    const raw = grpRaw(from, text, hops, path, TEAMHEX); if (!raw) return;
    seq++; pkts.push([seq, uptime(), tx ? 1 : 0, 5, 1, hops, raw.length, raw[2 + hops], tx ? 0 : ri(-30, 30), tx ? 0 : ri(-118, -80), hex(bytes(4)), hex(Uint8Array.from(path))]);
    raws.set(seq, { raw: hex(raw), score: ri(300, 990), air: Math.round(raw.length * 4.1) });
    if (pkts.length > 600) { const old = pkts.shift(); raws.delete(old[0]); }
  }
  const later = (ms, f) => setTimeout(f, ms);
  let roll = 40, helpOn = false;
  function matePos(m) { m.lat += m.dl; m.lon += m.dn; teamLine(m.name, `^P ${ll(m)} ${m.st}`, ri(1, 3)); }
  function answerRoll(s, only) { mates.forEach((m, i) => { if (!only || only.includes(m.name)) later(3000 + 2500 * i, () => teamLine(m.name, `^A ${s} ${m.st} ${ll(m)}`, 2)); }); }
  function teamStart() {
    teamLine("Ridge Base", "^S OK command post up at the trailhead", 1);
    mates.forEach((m) => matePos(m));
    teamLine("Ridge Base", "^M a1z WATER 38.68400,-121.17900 Spring by the oak", 1);
    teamLine("Ridge Base", "^M c7k HAZ 38.69900,-121.19500 Washout", 1);
    teamLine("Mara", "^Q CP 38.69500,-121.18400 At checkpoint", 2);
    const walk = () => { matePos(pick(mates)); later(ri(15000, 30000), walk); }; later(12000, walk);
    later(60000, () => { roll++; teamLine("Ridge Base", "^R " + roll, 1); answerRoll(roll, ["Mara", "Ana", "Kai"]); });
    const help = () => { const t = mates[1]; t.st = "HELP"; helpOn = true; teamLine("Tomas", `^H ${ll(t)} twisted ankle at the creek`, 2);
      later(120000, () => { if (!helpOn) return; helpOn = false; t.st = "OK"; teamLine("Tomas", "^S OK walking out with Mara", 2); });
      later(420000, help); };
    later(25000, help);
  }
  // what the team does with this page's own lines
  function teamHears(text) {
    let m;
    if ((m = /^\^R (\d{1,3})(?: (.+))?$/.exec(text))) { roll = +m[1]; answerRoll(roll, m[2] ? m[2].split(",") : null); }
    else if ((m = /^\^K ACK (.+)$/.exec(text)) && m[1] === "Tomas" && helpOn) later(5000, () => teamLine("Mara", "^K ENRT Tomas", 2));
    else if (/^\^K HEARD /.test(text)) { /* nothing to answer */ }
  }

  // ---- 5-minute history for two days: t,up,noise,tx_ms,rx_ms,recv,sent,rf,rd,sf,sd,rxerr,uniq,dup,nbr_strong,nbr_snr4,mqtt_ok,mqtt_err,heap,temp
  const hist = [];
  { let a = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let i = 576; i > 0; i--) {
      const hour = new Date((nowS() - i * 300) * 1000).getHours(), busy = 0.5 + 0.5 * Math.sin(((hour - 6) / 24) * 2 * Math.PI);
      const recv = Math.round(40 + 90 * busy + ri(0, 30)), sent = Math.round(recv * 0.35), uniq = Math.round(recv * 0.45);
      a = [a[0] + ri(2500, 9000), a[1] + ri(20000, 60000), a[2] + recv, a[3] + sent, a[4] + Math.round(recv * 0.8), a[5] + Math.round(recv * 0.2), a[6] + Math.round(sent * 0.8),
        a[7] + Math.round(sent * 0.2), a[8] + ri(0, 2), a[9] + uniq, a[10] + recv - uniq, 0, 0, a[13] + Math.round(recv * 0.9), a[14] + ri(0, 1)];
      hist.push([nowS() - i * 300, up0 - i * 300, -112 + ri(-3, 3), a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], a[8], a[9], a[10], ri(4, 7), ri(20, 36), a[13], a[14], 120000 + ri(0, 20000), 38 + ri(0, 6)]);
    } }

  // ---- what the radio's web server answers
  const cliOut = new Map();
  const regionSrc = "https://corescope.example";
  let traceState = {};
  const asks = new Map();
  let askN = 0;
  const answers = {
    whoami: () => ({ admin: true, viewer: false, viewers: false }),
    self: () => ({ ...self, uptime: uptime() }),
    nodes: () => ({ nodes: nodes.map(({ id, type, hops, snr, seen, lat, lon, name }) => ({ id, type, hops, snr, seen, lat, lon, name })), nbrs }),
    packets: (q) => { let since = +q.get("since") || 0; if (since > seq) since = 0;
      return { seq, now: uptime(), p: pkts.filter((p) => p[0] > since).slice(0, 256) }; },
    history: (q) => { const from = Math.max(0, +q.get("from") || 0); return { interval: 300, count: hist.length, s: hist.slice(from, from + 300) }; },
    grp: (q) => { const since = +q.get("since") || 0, g = [];
      for (const p of pkts) if (p[0] > since && p[3] === 5 && g.length < 64) g.push([p[0], p[1], p[2], p[8], p[5], raws.get(p[0]).raw]);
      return { seq, now: uptime(), g, next: g.length === 64 ? g[63][0] : seq }; },
    raw: (q) => { const r = raws.get(+q.get("seq")); return r ? { seq: +q.get("seq"), ...r } : { error: "gone" }; },
    region: () => ({ count: 0, age: 0, err: "", src: regionSrc, areas: [], nodes: [] }),
    alerts: () => ({ set: false, hint: "", flags: 7, msgs: [] }),
    statson: () => ({ on: false }),
    ha: () => ({ on: false }),
    feed: () => ({ on: false, msgs: [] }),
    sched: () => ({ on: false }),
    admin: () => ({ state: 0 }),
    room: () => ({ on: false, posts: [] }),
    trace: () => traceState,
    dm: () => ({ seq: 0, msgs: [], contacts: [] }),
    tls: () => ({ running: false, ok: 0, failed: 0, err: "", fingerprint: "" }),
    link: () => ({ on: false }),
    fwd: () => ({ on: false }),
    scopes: () => ({ scopes: [] }),
  };
  const stats = () => ({ uptime_s: uptime(), noise: -112 + ri(-2, 2), rssi: -96, snr: 7.5, ip: "192.168.1.57", network_medium: BRD[board][1].toLowerCase(), heap_free: 131000, heap_min: 98000,
    recv: pkts.length * 9, sent: pkts.length * 3, recv_flood: pkts.length * 7, recv_direct: pkts.length * 2, sent_flood: pkts.length * 2, sent_direct: pkts.length,
    slots: [{ n: 1, name: "mqtt.region.example", state: "ok", ok: 18342 + seq, err: 3 }, { n: 2, name: "observer.example.org", state: "ok", ok: 9120 + seq, err: 11 }] });
  const config = () => ({ name: self.name, lat: self.lat, lon: self.lon, freq: 910.525, bw: 62.5, sf: 7, cr: 5, tx: 22, repeat: true, role: "repeater" });

  const json = (o, status) => new Response(JSON.stringify(o), { status: status || 200, headers: { "Content-Type": "application/json" } });
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input.url, location.href);
    const method = ((init && init.method) || "GET").toUpperCase();
    // only the radio's own addresses are answered here; anything else goes the normal way, which the CSP keeps to this site
    if (url.origin !== location.origin || !url.pathname.startsWith("/api/")) return realFetch(input, init);
    prime();
    const p = url.pathname, q = url.searchParams;
    if (p === "/api/hx" && method === "GET") { const f = answers[q.get("k") || "self"]; return f ? json(f(q)) : json({ error: "not in the demo" }, 404); }
    if (p === "/api/stats") return json(stats());
    if (p === "/api/config" && method === "GET") return json(config());
    if (p === "/api/cli" && method === "POST") {
      let b = {}; try { b = JSON.parse((init && init.body) || "{}"); } catch (e) { /* ignored */ }
      const id = String(b.reqid || "").slice(0, 40), cmds = Array.isArray(b.cmds) ? b.cmds.slice(0, 8) : [];
      const reply = (c) => /^advert$/.test(c) ? (sendOwn(advertRaw(selfNode(), []), 4), "> OK - Advert sent") : /^get radio$/.test(c) ? "> 910.525,62.5,7,5"
        : /repeat/.test(c) ? "> on" : "> (demo: no radio here)";
      cliOut.set(id, cmds.map((c) => ({ cmd: String(c).slice(0, 80), out: reply(String(c)) })));
      return json({ ok: true });
    }
    if (p === "/api/cli/result") { const r = cliOut.get(q.get("reqid")) || []; return json({ done: true, busy: false, out: r, results: r }); }
    if (p === "/api/hx/chat" && method === "POST") {
      const form = new URLSearchParams((init && init.body) || ""), text = form.get("text") || "", key = form.get("key") || "";
      if (!text || new TextEncoder().encode(text).length > 140) return json({ error: "Type 1 to 140 characters" }, 400);
      if (!/^[0-9a-f]{32}$/.test(key)) return json({ error: "bad key" }, 400);
      if (key === TEAMHEX) teamHears(text);
      const path = []; seq++;
      const raw = grpRaw(self.name, text, 0, path, key);
      if (raw) { pkts.push([seq, uptime(), 1, 5, 1, 0, raw.length, raw[2], 0, 0, hex(bytes(4)), ""]); raws.set(seq, { raw: hex(raw), score: 0, air: Math.round(raw.length * 4.1) }); }
      return json({ ok: true });
    }
    const form = () => new URLSearchParams((init && init.body) || "");
    // Reach: a lookup is asked, then fetched by its id (as the node does it)
    if (p === "/api/hx/reach" && method === "POST") {
      const f = form(), id = String(++askN), k = String(f.get("k") || "").slice(0, 12), a = String(f.get("a") || "").slice(0, 200);
      asks.set(id, null); reach.ask(k, a).then((r) => asks.set(id, r || { none: true }));
      if (asks.size > 40) asks.delete(asks.keys().next().value);
      return json({ id });
    }
    if (p === "/api/hx/reach" && method === "GET") {
      const id = q.get("id");
      if (!asks.has(id)) return json({ error: "not found" }, 404);
      const r = asks.get(id);
      return r === null ? new Response("", { status: 202 }) : r.none ? json({ error: "not found" }, 404) : json(r);
    }
    if (p === "/api/hx/trace" && method === "POST") {
      const path = String(form().get("path") || "").slice(0, 36), codes = path.match(/../g) || [];
      traceState = { busy: true }; reach.trace(codes).then((t) => { traceState = { done: true, ...t }; });
      return json({ ok: true });
    }
    if (method === "POST") return json({ error: "This is a demo: changes aren't kept." }, 403);
    return json({ error: "not in the demo" }, 404);
  };
})();
