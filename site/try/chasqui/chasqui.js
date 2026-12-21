// Chasqui simulator for the Try page: a made-up team on a simulated MeshCore mesh, which visitors can set up for
// their own team, ground and drill, and share as a link. It shows how Chasqui behaves, not real radio range.
// Everything a shared link or a file brings in is checked and cut to size, and drawn as text only. MIT licence.
{
"use strict";
const W = 1000, H = 640;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const clone = (o) => JSON.parse(JSON.stringify(o));
const TOK = ["OK", "MOVE", "RALLY", "OUT", "S1", "S2", "S3"];
const ROLES = { runner: "Runner", lead: "Team lead", medic: "Medic", sweep: "Sweep", driver: "Driver" };
const RTAG = { runner: "", lead: "L", medic: "+", sweep: "S", driver: "D" };
const EVT = { help: "Calls for help", clear: "Is OK again", roll: "Roll call", quick: "Quick report", status: "Sets status",
  stop: "Stops moving", go: "Moves on", battery: "Radio goes flat", down: "Repeater goes down", up: "Repeater back up" };
const EVT_WHO = { help: "p", clear: "p", quick: "p", status: "p", stop: "p", go: "p", battery: "p", down: "r", up: "r", roll: "" };
const DEFQ = [["HERE", "I'm here"], ["CP", "At checkpoint"], ["WATER", "Need water"], ["MED", "Need medic"], ["HAZ", "Hazard here"], ["CLEAR", "All clear"], ["LATE", "Running late"], ["RTB", "Heading back"]];
const loop = (pts) => pts.concat([pts[0]]);

// ---------- starting points ----------
const PRESETS = {
  sar: { v: 1, name: "Search team in the hills", team: "Ridge-7", terrain: "hills", mapKm: 5, origin: [38.712, -121.215], rangeM: 1900, loss: 8,
    labels: ["", "", "", "", "", "", ""], quick: DEFQ,
    cp: { x: 120, y: 520 }, reps: [{ name: "R1 Hilltop", x: 380, y: 330 }, { name: "R2 Saddle", x: 720, y: 200 }],
    cps: [{ name: "Ford", x: 470, y: 262 }, { name: "Overlook", x: 640, y: 120 }], zones: [{ x: 560, y: 430, r: 55 }],
    people: [
      { name: "Ana", role: "lead", pace: 1.3, path: [[150, 500], [300, 430], [420, 380], [520, 420], [600, 470], [480, 520], [300, 540], [160, 520]] },
      { name: "Diego", role: "runner", pace: 1.2, path: [[140, 540], [260, 470], [380, 360], [470, 262], [560, 170], [640, 120], [560, 90], [440, 140], [300, 260], [180, 420]] },
      { name: "Rosa", role: "medic", pace: 1.4, path: [[160, 500], [400, 240], [620, 140], [820, 100], [920, 220], [880, 330], [760, 300], [600, 260], [400, 320], [180, 480]] },
      { name: "Kai", role: "sweep", pace: 1.1, path: [[130, 510], [250, 560], [420, 590], [620, 560], [780, 480], [700, 420], [500, 470], [260, 560], [140, 520]] },
      { name: "Lena", role: "runner", pace: 1.0, path: [[110, 500], [200, 380], [260, 250], [330, 140], [420, 80], [360, 60], [260, 150], [180, 330], [120, 490]] }],
    events: [{ t: 75, type: "help", who: "Diego", note: "fell at the ford" }, { t: 240, type: "roll" }, { t: 300, type: "down", who: "R2 Saddle" },
      { t: 330, type: "quick", who: "Rosa", note: "HAZ" }, { t: 390, type: "battery", who: "Lena" }, { t: 450, type: "roll" }, { t: 560, type: "up", who: "R2 Saddle" }] },
  qfest: { v: 1, name: "Ham camp in the desert (Quartzfest-style sample)", team: "QF-Net", terrain: "desert", mapKm: 6, origin: [33.692, -114.262], rangeM: 2800, loss: 5,
    labels: ["OK", "ON PATROL", "AT POST", "OFF DUTY", "", "", ""],
    quick: [["HERE", "I'm here"], ["WATER", "Need water"], ["MED", "Need medic"], ["HEAT", "Heat: need shade"], ["LOST", "Lost person"], ["CLEAR", "All clear"], ["PARK", "Parking full"], ["RTB", "Heading back"]],
    cp: { x: 470, y: 330 }, reps: [{ name: "R1 Camp mast", x: 420, y: 360 }, { name: "R2 Low ridge", x: 820, y: 170 }],
    cps: [{ name: "Gate", x: 90, y: 560 }, { name: "Parking", x: 230, y: 470 }, { name: "Swap meet", x: 600, y: 390 }, { name: "Forum tent", x: 540, y: 250 }, { name: "Water", x: 400, y: 410 }, { name: "Trailhead", x: 760, y: 220 }],
    zones: [{ x: 700, y: 520, r: 70 }, { x: 930, y: 330, r: 50 }],
    people: [
      { name: "Gate", role: "runner", pace: 0, path: [[95, 548]] },
      { name: "Parking", role: "runner", pace: 0.9, path: loop([[230, 470], [320, 520], [180, 540], [150, 440]]) },
      { name: "Swap meet", role: "runner", pace: 0.5, path: loop([[600, 390], [650, 420], [560, 430]]) },
      { name: "Medic cart", role: "medic", pace: 2.2, path: loop([[470, 345], [600, 390], [760, 220], [540, 250], [230, 470], [90, 560], [400, 410]]) },
      { name: "Sweep", role: "sweep", pace: 1.3, path: loop([[470, 330], [700, 470], [860, 560], [960, 420], [900, 250], [760, 220]]) },
      { name: "Hike lead", role: "lead", pace: 1.0, path: [[760, 220], [820, 160], [880, 100], [950, 60], [980, 120], [900, 200], [780, 230]] }],
    events: [{ t: 45, type: "quick", who: "Swap meet", note: "WATER" }, { t: 130, type: "help", who: "Hike lead", note: "heat exhaustion on the ridge trail" },
      { t: 270, type: "roll" }, { t: 330, type: "battery", who: "Gate" }, { t: 380, type: "quick", who: "Parking", note: "PARK" },
      { t: 450, type: "roll" }, { t: 520, type: "down", who: "R2 Low ridge" }, { t: 560, type: "quick", who: "Sweep", note: "LOST" }] },
  race: { v: 1, name: "Trail race marshals", team: "Race-Ops", terrain: "hills", mapKm: 10, origin: [39.1, -120.95], rangeM: 2600, loss: 8,
    labels: ["", "", "", "", "", "", ""],
    quick: [["HERE", "I'm here"], ["MED", "Need medic"], ["WATER", "Aid needs water"], ["LATE", "Runner overdue"], ["DNF", "Runner dropped"], ["CUT", "Cut-off passed"], ["CLEAR", "Course clear"], ["RTB", "Heading back"]],
    cp: { x: 110, y: 560 }, reps: [{ name: "R1 Fire lookout", x: 450, y: 300 }, { name: "R2 Ridge", x: 760, y: 170 }],
    cps: [{ name: "Aid 1", x: 300, y: 430 }, { name: "Aid 2", x: 560, y: 250 }, { name: "Aid 3", x: 850, y: 300 }, { name: "Finish", x: 120, y: 590 }], zones: [{ x: 680, y: 420, r: 60 }],
    people: [
      { name: "Aid 1", role: "runner", pace: 0, path: [[300, 440]] },
      { name: "Aid 2", role: "runner", pace: 0, path: [[560, 262]] },
      { name: "Aid 3", role: "medic", pace: 0, path: [[850, 312]] },
      { name: "Sweep", role: "sweep", pace: 1.0, path: [[120, 580], [300, 430], [420, 330], [560, 250], [700, 200], [850, 300], [760, 450], [560, 520], [320, 560], [130, 585]] },
      { name: "Bike", role: "driver", pace: 3.0, path: loop([[120, 580], [300, 430], [560, 250], [850, 300], [560, 520]]) }],
    events: [{ t: 90, type: "quick", who: "Aid 2", note: "LATE" }, { t: 170, type: "help", who: "Sweep", note: "runner down on the climb" }, { t: 300, type: "roll" },
      { t: 360, type: "down", who: "R1 Fire lookout" }, { t: 420, type: "roll" }, { t: 520, type: "up", who: "R1 Fire lookout" }] },
  town: { v: 1, name: "Festival staff in town", team: "Fest-Crew", terrain: "town", mapKm: 1.5, origin: [37.81, -122.27], rangeM: 450, loss: 12,
    labels: ["OK", "ON THE MOVE", "AT POST", "ON BREAK", "", "", ""],
    quick: [["HERE", "I'm here"], ["MED", "Need medic"], ["LOST", "Lost child"], ["CROWD", "Crowd building"], ["SEC", "Need security"], ["CLEAR", "All clear"], ["WATER", "Need water"], ["RTB", "Heading back"]],
    cp: { x: 500, y: 320 }, reps: [{ name: "R1 Roof", x: 260, y: 200 }, { name: "R2 Roof", x: 760, y: 440 }],
    cps: [{ name: "Main stage", x: 820, y: 160 }, { name: "Gate A", x: 80, y: 320 }, { name: "Gate B", x: 940, y: 600 }, { name: "First aid", x: 520, y: 360 }],
    zones: [{ x: 380, y: 140, r: 45 }, { x: 640, y: 260, r: 50 }, { x: 380, y: 480, r: 55 }, { x: 640, y: 560, r: 40 }],
    people: [
      { name: "Stage lead", role: "lead", pace: 0.4, path: loop([[820, 170], [880, 220], [760, 200]]) },
      { name: "Gate A", role: "runner", pace: 0, path: [[90, 330]] },
      { name: "Gate B", role: "runner", pace: 0, path: [[930, 590]] },
      { name: "Medic", role: "medic", pace: 0.8, path: loop([[520, 360], [700, 320], [820, 200], [500, 320], [200, 330]]) },
      { name: "Roamer", role: "runner", pace: 1.0, path: loop([[500, 300], [200, 120], [120, 480], [520, 600], [900, 560], [920, 120]]) }],
    events: [{ t: 60, type: "quick", who: "Roamer", note: "LOST" }, { t: 150, type: "help", who: "Gate B", note: "someone collapsed at the gate" }, { t: 260, type: "roll" },
      { t: 320, type: "battery", who: "Gate A" }, { t: 380, type: "quick", who: "Stage lead", note: "CROWD" }, { t: 440, type: "roll" }] },
};
const PRESET_NAMES = { sar: "Search team in the hills", qfest: "Ham camp in the desert (Quartzfest-style)", race: "Trail race marshals", town: "Festival staff in town" };

// ---------- checking a setup (from a link, a file or this browser: hostile until proven otherwise) ----------
const num = (v, lo, hi, d) => (typeof v === "number" && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const str = (v, n, d) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, n) : d);
const word = (v, d) => { const w = str(v, 8, "").toUpperCase().replace(/[^A-Z0-9]/g, ""); return w || d; };
const pt = (p) => (Array.isArray(p) ? [num(p[0], 0, W, 500), num(p[1], 0, H, 320)] : [500, 320]);
function sanitize(c) {
  if (!c || typeof c !== "object") throw new Error("not a setup");
  const o = {
    v: 1, name: str(c.name, 40, "My team") || "My team", team: str(c.team, 23, "Team") || "Team",
    terrain: ["hills", "desert", "town", "flat"].includes(c.terrain) ? c.terrain : "hills",
    mapKm: num(c.mapKm, 1, 20, 5), rangeM: num(c.rangeM, 200, 8000, 1500), loss: num(c.loss, 0, 50, 8),
    origin: Array.isArray(c.origin) ? [num(c.origin[0], -80, 80, 38.7), num(c.origin[1], -180, 180, -121.2)] : [38.7, -121.2],
    labels: TOK.map((_, i) => str(Array.isArray(c.labels) ? c.labels[i] : "", 10, "").trim()),
    quick: (Array.isArray(c.quick) ? c.quick : []).slice(0, 8).filter(Array.isArray).map((q) => [word(q[0], "NOTE"), str(q[1], 18, "Report") || "Report"]),
    cp: { x: num(c.cp && c.cp.x, 0, W, 120), y: num(c.cp && c.cp.y, 0, H, 520) },
    reps: (Array.isArray(c.reps) ? c.reps : []).slice(0, 8).map((r, i) => ({ name: str(r && r.name, 20, "") || "R" + (i + 1), x: num(r && r.x, 0, W, 500), y: num(r && r.y, 0, H, 300) })),
    cps: (Array.isArray(c.cps) ? c.cps : []).slice(0, 12).map((r, i) => ({ name: str(r && r.name, 20, "") || "Checkpoint " + (i + 1), x: num(r && r.x, 0, W, 500), y: num(r && r.y, 0, H, 300) })),
    zones: (Array.isArray(c.zones) ? c.zones : []).slice(0, 16).map((z) => ({ x: num(z && z.x, 0, W, 500), y: num(z && z.y, 0, H, 300), r: num(z && z.r, 15, 200, 60) })),
    people: [], events: [],
  };
  const seen = new Set();
  for (const p of (Array.isArray(c.people) ? c.people : []).slice(0, 12)) {
    let n = str(p && p.name, 16, "").trim() || "Runner";
    while (seen.has(n) || n === "CP") n = n.slice(0, 13) + (seen.size + 1);
    seen.add(n);
    const path = (Array.isArray(p.path) ? p.path : []).slice(0, 40).map(pt);
    o.people.push({ name: n, role: ROLES[p.role] ? p.role : "runner", pace: num(p.pace, 0, 4, 1), path: path.length ? path : [[o.cp.x + 20, o.cp.y]] });
  }
  for (const e of (Array.isArray(c.events) ? c.events : []).slice(0, 40)) {
    if (!e || !EVT[e.type]) continue;
    o.events.push({ t: Math.round(num(e.t, 0, 7200, 60)), type: e.type, who: str(e.who, 20, ""), note: str(e.note, 40, "") });
  }
  o.events.sort((a, b) => a.t - b.t);
  return o;
}

// ---------- state ----------
let C = sanitize(clone(PRESETS.sar)), S, CPV, mode = "run";
const undoStack = [];
const mPU = () => (C.mapKm * 1000) / W;
const rangeU = () => C.rangeM / mPU();
const cosLat = () => Math.cos((C.origin[0] * Math.PI) / 180) * 111000;
const ll = (x, y) => [(C.origin[0] - (y * mPU()) / 111000).toFixed(5), (C.origin[1] + (x * mPU()) / cosLat()).toFixed(5)];
const xy = (p) => (p ? [((p[1] - C.origin[1]) * cosLat()) / mPU(), ((C.origin[0] - p[0]) * 111000) / mPU()] : null);
const lab = (t) => (t === "HELP" ? "HELP" : (C.labels[TOK.indexOf(t)] || t));
const qtext = (k) => { const q = C.quick.find((q) => q[0] === k); return q ? q[1] : k; };
const COL = {};

function mkRunner(p) {
  return { id: p.name, name: p.name, role: "run", job: p.role, x: p.path[0][0], y: p.path[0][1], path: p.path, pi: p.path.length > 1 ? 1 : 0, sp: p.pace,
    st: "OK", help: false, lastTx: -1e9, lastTxXY: [p.path[0][0], p.path[0][1]], ack: null, mates: {}, rollSeen: 0, rollAns: true,
    helpTries: 0, helpAt: 0, stopped: p.pace === 0 || p.path.length < 2, dead: false, goTo: null, responder: null };
}
function start() {
  S = { t: 9 * 3600, t0: 9 * 3600, play: true, air: 0, msgs: 0, seq: 0, roll: null, sel: (C.people.find((p) => p.pace > 0 && p.path.length > 1) || C.people[0] || {}).name || null, rings: [], pend: [], drill: false,
    fired: new Set(), rep: { helps: [], rolls: [], sent: 0, nobody: 0, missed: 0, quiet: {} },
    nodes: [{ id: "CP", name: "CP", role: "cp", x: C.cp.x, y: C.cp.y }].concat(C.reps.map((r) => ({ id: r.name, name: r.name, role: "rep", x: r.x, y: r.y, on: true })), C.people.map(mkRunner)) };
  CPV = { team: {}, alerts: [] };
  $("log").innerHTML = "";
  $("tally").hidden = true;
  $("cpsub").textContent = "Hoptics P4 Console · team " + C.team;
  // everyone checks in at the start
  runners().forEach((r, i) => later(1 + i * 4, () => sendPos(r, r.stopped ? "OK" : "MOVE")));
  paintTerrain();
  drawCP(); drawDev(); drawTl(); drawReport();
}
const N = (id) => S.nodes.find((n) => n.id === id);
const runners = () => S.nodes.filter((n) => n.role === "run");
const later = (s, fn) => S.pend.push({ at: S.t + s, fn });
const hms = (t) => { t = Math.floor(t) % 86400; return [(t / 3600) | 0, ((t / 60) | 0) % 60, t % 60].map((v) => String(v).padStart(2, "0")).join(":"); };
const ms = (t) => `${(t / 60) | 0}:${String(Math.round(t % 60)).padStart(2, "0")}`;

// ---------- the mesh ----------
const d2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function blocked(a, b) { // a dead spot between two radios (or around either)
  for (const z of C.zones) {
    const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((z.x - a.x) * dx + (z.y - a.y) * dy) / L));
    if (Math.hypot(a.x + t * dx - z.x, a.y + t * dy - z.y) < z.r) return true;
  }
  return false;
}
const live = (n) => !(n.role === "rep" && !n.on) && !(n.role === "run" && n.dead);
function transmit(from, line, isNew) {
  if (!live(from)) return;
  const loss = C.loss / 100, R = rangeU();
  S.air += (180 + (line.length + from.name.length + 18) * 9) / 1000;
  S.msgs++;
  const got = new Map(), q = [[from, 0, 0]], done = new Set([from.id]);
  while (q.length) {
    const [tx, hop, delay] = q.shift();
    S.rings.push({ x: tx.x, y: tx.y, t0: S.t + delay, col: tx.role === "rep" ? "#c79bff" : "#ffd9a8" });
    for (const n of S.nodes) {
      if (n === tx || n === from || !live(n)) continue;
      if (d2(n, tx) > R || blocked(n, tx) || Math.random() < loss) continue;
      if (!got.has(n.id) || got.get(n.id).hop > hop) got.set(n.id, { hop, delay: delay + 0.6 + hop * 0.2 });
      if (n.role === "rep" && !done.has(n.id)) { done.add(n.id); q.push([n, hop + 1, delay + 1.2]); }
    }
  }
  let reached = 0;
  const team = runners().filter((r) => !r.dead).length; // everyone else with a working radio, plus the command post
  for (const [id, g] of got) { const n = N(id); if (n.role === "rep") continue; reached++; S.pend.push({ at: S.t + g.delay, to: n, from, line, hop: g.hop }); }
  if (S.drill) { S.rep.sent++; if (!reached) S.rep.nobody++; else if (reached < team) S.rep.missed++; }
  logLine(from.name, line, isNew ? "nw" : "", `${reached}/${team} heard`, reached === 0);
}
function deliver(p) {
  const m = parse(p.line);
  if (!m || !live(p.to)) return;
  if (p.to.role === "cp") cpGet(p.from, m, p.hop); else runGet(p.to, p.from, m, p.hop);
}
function parse(l) {
  const t = l.split(" ");
  if (!t[0] || t[0][0] !== "^") return null;
  const k = t[0][1], pos = (s) => (s && s.includes(",") ? s.split(",").map(Number) : null);
  if (k === "P") return { k, pos: pos(t[1]), st: t[2] };
  if (k === "S") return { k, st: t[1], note: t.slice(2).join(" ") };
  if (k === "H") return { k, pos: pos(t[1]), note: t.slice(2).join(" ") };
  if (k === "R") return { k, seq: +t[1], names: t[2] ? t.slice(2).join(" ").split(",") : null };
  if (k === "A") return { k, seq: +t[1], st: t[2], pos: pos(t[3]) };
  if (k === "Q") return { k, pre: t[1], pos: pos(t[2]) };
  if (k === "K") return { k, what: t[t.length - 1], who: t.slice(1, -1).join(" ") };
  return null;
}
// names can have spaces: on the air a Q, K or R line keeps them as they are (a stock app shows the line as text)

// ---------- the command post ----------
function cpGet(from, m, hop) {
  const r = CPV.team[from.name] || (CPV.team[from.name] = { st: "OK", ts: S.t, hop, xy: null, note: "" });
  r.ts = S.t; r.hop = hop;
  if (m.pos) r.xy = xy(m.pos);
  if (m.k === "P" || m.k === "S") { r.st = m.st; if (m.st !== "HELP") clearHelp(from.name); }
  if (m.k === "Q") { r.note = qtext(m.pre); r.noteXY = r.xy; addAlert(from.name, qtext(m.pre), "q"); }
  if (m.k === "H") { r.st = "HELP"; addAlert(from.name, m.note || "no note", "h"); }
  if (m.k === "A" && S.roll && m.seq === S.roll.seq) { if (!S.roll.ans.has(from.name)) S.roll.ans.set(from.name, S.t); r.st = m.st; }
  if (m.k === "K") noteAck(m.who, from.name, m.what);
  drawCP();
}
function addAlert(name, note, kind) {
  if (CPV.alerts.find((a) => a.name === name && a.kind === kind && !a.done && a.note === note)) return;
  CPV.alerts.unshift({ name, note, kind, done: false, acks: [], at: S.t });
  let q = 0;
  CPV.alerts = CPV.alerts.filter((a) => a.kind !== "q" || a.done || ++q <= 3).slice(0, 10);
}
function clearHelp(name) { for (const a of CPV.alerts) if (a.name === name && a.kind === "h") a.done = true; }
function noteAck(who, by, what) {
  const a = CPV.alerts.find((a) => a.name === who && a.kind === "h" && !a.done);
  const t = (by === "CP" ? "Command post" : by) + (what === "ENRT" ? " is on the way" : " acknowledged");
  if (a && !a.acks.includes(t)) a.acks.push(t);
}

// ---------- the runners ----------
function runGet(me, from, m, hop) {
  const mt = me.mates[from.name] || (me.mates[from.name] = { st: "OK", ts: S.t, hop, xy: null });
  mt.ts = S.t; mt.hop = hop;
  if (m.pos) mt.xy = xy(m.pos);
  if (m.st) mt.st = m.st;
  if (m.k === "H") mt.st = "HELP";
  if (m.k === "R" && (m.seq > me.rollSeen || (m.names && m.names.includes(me.name) && !me.rollAns))) {
    me.rollSeen = m.seq; me.rollAt = S.t; me.rollAns = false;
    if (me.id !== S.sel) later(8 + Math.random() * 50, () => answerRoll(me));
    else banner("info", `Roll call #${m.seq} from the command post: tap a status to answer`);
  }
  if (m.k === "K" && m.who === me.name) {
    me.ack = me.ack || [];
    me.ack.push(from.name === "CP" ? "Command post acknowledged" : from.name + " is on the way");
    const h = S.rep.helps.find((h) => h.who === me.name && !h.ack);
    if (h) { h.ack = S.t; h.by = from.name === "CP" ? "the command post" : from.name; }
    if (me.id === S.sel) banner("good", "Help is coming: " + me.ack.join(" · "));
  }
  if (m.k === "H" && !me.help && me.id !== S.sel) maybeRespond(me, from);
  if (me.id === S.sel) { if (m.k === "H") banner("bad", `${from.name} NEEDS HELP · ${dist(me, mt.xy)}`); drawDev(); }
}
function maybeRespond(me, from) { // the nearest free teammate who heard it offers to go
  const c = runners().filter((r) => r !== from && !r.help && !r.dead && r.id !== S.sel && r.mates[from.name]).sort((a, b) => d2(a, from) - d2(b, from));
  if (c[0] === me && !from.responder) { from.responder = me.name; later(20, () => goHelp(me, from)); }
}
function goHelp(r, v) { transmit(r, `^K ${v.name} ENRT`, true); r.goTo = v; r.stopped = false; r.st = "MOVE"; }
function answerRoll(me) { if (me.rollAns || me.dead) return; me.rollAns = true; const [la, lo] = ll(me.x, me.y); transmit(me, `^A ${me.rollSeen} ${me.st} ${la},${lo}`); }
function dist(me, p) {
  if (!p) return "no position";
  const dx = p[0] - me.x, dy = p[1] - me.y, km = (Math.hypot(dx, dy) * mPU()) / 1000;
  const dir = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round((((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360) / 45) % 8];
  return km < 1 ? Math.round(km * 1000) + " m " + dir : km.toFixed(1) + " km " + dir;
}
function sendPos(me, st) { const [la, lo] = ll(me.x, me.y); me.st = st; transmit(me, `^P ${la},${lo} ${st}`); me.lastTx = S.t; me.lastTxXY = [me.x, me.y]; }
function sendStatus(me, st) {
  if (me.help && st !== "HELP") { me.help = false; me.ack = null; me.stopped = me.sp === 0; }
  if (me.rollSeen && !me.rollAns) { me.rollAns = true; me.st = st; const [la, lo] = ll(me.x, me.y); transmit(me, `^A ${me.rollSeen} ${st} ${la},${lo}`); if (me.id === S.sel) banner("good", "Roll call answered"); return; }
  sendPos(me, st);
}
function sendQuick(me, k) { const [la, lo] = ll(me.x, me.y); transmit(me, `^Q ${k} ${la},${lo}`, true); me.lastTx = S.t; me.lastTxXY = [me.x, me.y]; if (me.id === S.sel) banner("info", `Sent "${qtext(k)}" with your position`); }
function sendHelp(me, note) {
  if (me.dead) return;
  me.help = true; me.st = "HELP"; me.stopped = true; me.ack = null; me.helpTries = 1; me.helpAt = S.t; me.responder = null;
  if (S.drill) S.rep.helps.push({ who: me.name, at: S.t, ack: 0, arrive: 0, by: "" });
  const [la, lo] = ll(me.x, me.y);
  transmit(me, `^H ${la},${lo} ${note || ""}`.trim());
  if (me.id === S.sel) banner("bad", "NEED HELP sent. Waiting for an answer…");
}

// ---------- the clock ----------
let last = performance.now();
function tick(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (S.play && mode === "run") {
    const step = dt * +$("spd").value;
    S.t += step;
    for (const r of runners()) move(r, step);
    S.pend.sort((a, b) => a.at - b.at);
    while (S.pend.length && S.pend[0].at <= S.t) { const p = S.pend.shift(); p.fn ? p.fn() : deliver(p); }
    for (const r of runners()) auto(r);
    if (S.drill) fireEvents();
    if (S.roll) drawTally();
  }
  draw();
  $("clock").textContent = hms(S.t);
  requestAnimationFrame(tick);
}
function move(r, step) {
  if (r.dead || r.st === "OUT") return;
  let tx, ty;
  if (r.goTo) {
    tx = r.goTo.x + 12; ty = r.goTo.y + 8;
    if (Math.hypot(tx - r.x, ty - r.y) < 4) {
      r.x = tx; r.y = ty;
      const h = S.rep.helps.find((h) => h.who === r.goTo.name && !h.arrive);
      if (h) { h.arrive = S.t; h.arriver = r.name; }
      return;
    }
  } else { if (r.stopped) return; const p = r.path[r.pi]; tx = p[0]; ty = p[1]; }
  const dx = tx - r.x, dy = ty - r.y, dd = Math.hypot(dx, dy), v = (Math.max(r.sp, 1) * step * 1.25) / mPU(); // about 1.25 m/s at pace 1
  if (dd <= v) { r.x = tx; r.y = ty; if (!r.goTo) r.pi = (r.pi + 1) % r.path.length; } else { r.x += (dx / dd) * v; r.y += (dy / dd) * v; }
}
function auto(r) {
  if (r.dead) return;
  const moved = Math.hypot(r.x - r.lastTxXY[0], r.y - r.lastTxXY[1]) * mPU();
  const due = $("smart").checked ? (moved > 150 && S.t - r.lastTx > 60) || S.t - r.lastTx > 900 : S.t - r.lastTx > 300;
  if (due && !r.help) sendPos(r, r.id === S.sel ? r.st : r.goTo || !r.stopped ? "MOVE" : r.st === "MOVE" ? "OK" : r.st);
  if (r.help && !r.ack && $("retry").checked && r.helpTries < 4 && S.t - r.helpAt >= 30 * r.helpTries) {
    r.helpTries++; const [la, lo] = ll(r.x, r.y); transmit(r, `^H ${la},${lo} repeat ${r.helpTries - 1}`, true);
  }
  if (r.id === S.sel && r.rollSeen && !r.rollAns && $("autoAns").checked && S.t - r.rollAt > 60) { answerRoll(r); banner("info", "Your radio answered the roll call for you"); }
}
function fireEvents() {
  C.events.forEach((e, i) => {
    if (S.fired.has(i) || S.t - S.t0 < e.t) return;
    S.fired.add(i);
    const p = N(e.who), what = `${EVT[e.type]}${e.who ? ": " + e.who : ""}${e.note && e.type !== "quick" && e.type !== "status" ? " (" + e.note + ")" : ""}`;
    logLine("Drill", what, "ev", "", false);
    if (e.type === "roll") { callRoll(); return; }
    if ((e.type === "down" || e.type === "up") && p && p.role === "rep") { p.on = e.type === "up"; return; }
    if (!p || p.role !== "run") return;
    if (e.type === "help") sendHelp(p, e.note);
    if (e.type === "clear") sendStatus(p, "OK");
    if (e.type === "quick") sendQuick(p, word(e.note, C.quick[0] ? C.quick[0][0] : "HERE"));
    if (e.type === "status") sendStatus(p, TOK.includes(word(e.note, "OK")) ? word(e.note, "OK") : "OK");
    if (e.type === "stop") p.stopped = true;
    if (e.type === "go") p.stopped = p.sp === 0;
    if (e.type === "battery") { p.dead = true; S.rep.quiet[p.name] = S.t; }
    drawDev();
  });
  drawTl(); drawReport();
}
function callRoll() {
  S.seq++;
  S.roll = { seq: S.seq, at: S.t, ans: new Map() };
  if (S.drill) S.rep.rolls.push(S.roll);
  transmit(N("CP"), `^R ${S.seq}`);
  drawCP();
}

// ---------- the map ----------
const cv = $("map"), cx = cv.getContext("2d");
const terr = document.createElement("canvas");
const T = { hills: { base: [30, 26, 19], line: [38, 30, 18], amp: 1 }, desert: { base: [58, 46, 31], line: [22, 18, 10], amp: 0.35 }, town: { base: [26, 25, 24], line: [0, 0, 0], amp: 0 }, flat: { base: [28, 25, 20], line: [0, 0, 0], amp: 0 } };
function hgt(x, y) {
  return Math.sin(x / 140) * Math.cos(y / 110) * 40 + Math.exp(-((x - 430) ** 2 + (y - 290) ** 2) / 18000) * 90 + Math.exp(-((x - 700) ** 2 + (y - 170) ** 2) / 26000) * 110 + Math.sin((x + y) / 90) * 12 - y * 0.06;
}
let terrKey = "";
function paintTerrain(force) {
  if (!S) return;
  const key = [C.terrain, C.mapKm, cv.width, cv.height].join();
  if (!force && key === terrKey) return;
  terrKey = key;
  terr.width = cv.width; terr.height = cv.height;
  const t = terr.getContext("2d", { willReadFrequently: true }), sc = cv.width / W, dp = cv.width / (cv.clientWidth || W), th = T[C.terrain];
  const img = t.createImageData(terr.width, terr.height), px = img.data;
  for (let j = 0; j < terr.height; j++)
    for (let i = 0; i < terr.width; i++) {
      const k = (j * terr.width + i) * 4;
      let r = th.base[0], g = th.base[1], b = th.base[2];
      if (th.amp) {
        const h = hgt(i / sc, j / sc) * th.amp, f = ((h % 14) + 14) % 14, sh = Math.max(0, Math.min(1, (h + 40) / 200));
        r += sh * 26; g += sh * 20; b += sh * 12;
        if (f < 0.9) { r += th.line[0]; g += th.line[1]; b += th.line[2]; }
      }
      px[k] = r; px[k + 1] = g; px[k + 2] = b; px[k + 3] = 255;
    }
  t.putImageData(img, 0, 0);
  t.lineCap = "round";
  if (C.terrain === "hills") {
    t.strokeStyle = "#3d6b8a"; t.lineWidth = 7 * sc; t.beginPath();
    [[0, 330], [150, 360], [300, 310], [380, 330], [520, 250], [600, 230], [760, 260], [1000, 240]].forEach(([x, y], i) => (i ? t.lineTo(x * sc, y * sc) : t.moveTo(x * sc, y * sc)));
    t.stroke();
  }
  if (C.terrain === "desert") { // dry washes
    t.strokeStyle = "#7a6748"; t.lineWidth = 3 * sc; t.setLineDash([2 * sc, 7 * sc]);
    for (const w of [[[0, 200], [200, 240], [420, 210], [640, 280], [1000, 260]], [[300, 640], [420, 560], [520, 520], [700, 520], [900, 640]]]) { t.beginPath(); w.forEach(([x, y], i) => (i ? t.lineTo(x * sc, y * sc) : t.moveTo(x * sc, y * sc))); t.stroke(); }
    t.setLineDash([]);
  }
  if (C.terrain === "town" || C.terrain === "flat") {
    t.strokeStyle = C.terrain === "town" ? "#46413a" : "#2f2a22"; t.lineWidth = (C.terrain === "town" ? 6 : 1) * sc;
    for (let x = 60; x < W; x += 120) { t.beginPath(); t.moveTo(x * sc, 0); t.lineTo(x * sc, H * sc); t.stroke(); }
    for (let y = 40; y < H; y += 100) { t.beginPath(); t.moveTo(0, y * sc); t.lineTo(W * sc, y * sc); t.stroke(); }
  }
  // the scale bar
  const km = C.mapKm >= 8 ? 2 : C.mapKm >= 3 ? 1 : C.mapKm >= 1.5 ? 0.5 : 0.2, len = (km * 1000) / mPU();
  t.fillStyle = "#cbbd9f"; t.fillRect((960 - len) * sc, 612 * sc, len * sc, 3 * sc);
  t.font = `${13 * dp}px Rubik,sans-serif`; t.fillText(km >= 1 ? km + " km" : km * 1000 + " m", (960 - len) * sc, 604 * sc);
}
function fit() { const r = cv.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); cv.width = Math.round(r.width * d); cv.height = Math.round(((r.width * d) * H) / W); paintTerrain(true); }
const ro = new ResizeObserver(fit);
ro.observe(cv);
function draw() {
  const sc = cv.width / W, dp = cv.width / (cv.clientWidth || W);
  cx.drawImage(terr, 0, 0);
  // dead spots, routes and checkpoints
  for (const z of C.zones) {
    cx.save(); cx.beginPath(); cx.arc(z.x * sc, z.y * sc, z.r * sc, 0, 7); cx.clip();
    cx.fillStyle = "rgba(0,0,0,.35)"; cx.fillRect((z.x - z.r) * sc, (z.y - z.r) * sc, 2 * z.r * sc, 2 * z.r * sc);
    cx.strokeStyle = "rgba(255,90,54,.45)"; cx.lineWidth = 1.5 * dp;
    for (let k = -z.r * 2; k < z.r * 2; k += 9) { cx.beginPath(); cx.moveTo((z.x + k - z.r) * sc, (z.y - z.r) * sc); cx.lineTo((z.x + k + z.r) * sc, (z.y + z.r) * sc); cx.stroke(); }
    cx.restore();
    cx.strokeStyle = "rgba(255,90,54,.7)"; cx.lineWidth = 1.5 * dp; cx.beginPath(); cx.arc(z.x * sc, z.y * sc, z.r * sc, 0, 7); cx.stroke();
  }
  cx.setLineDash([3 * dp, 6 * dp]);
  for (const p of C.people) {
    if (p.path.length < 2) continue;
    const sel = mode === "edit" && $("routeFor").value === p.name;
    cx.strokeStyle = sel ? "#ffd9a8" : "#7a6a50"; cx.lineWidth = (sel ? 2.5 : 1.5) * dp;
    cx.beginPath(); p.path.forEach(([x, y], i) => (i ? cx.lineTo(x * sc, y * sc) : cx.moveTo(x * sc, y * sc))); cx.stroke();
    if (sel) { cx.setLineDash([]); cx.fillStyle = "#ffd9a8"; for (const [x, y] of p.path) { cx.beginPath(); cx.arc(x * sc, y * sc, 4 * dp, 0, 7); cx.fill(); } cx.setLineDash([3 * dp, 6 * dp]); }
  }
  cx.setLineDash([]);
  cx.font = `500 ${12 * dp}px Rubik,sans-serif`;
  for (const c of C.cps) { cx.fillStyle = "#e9d8b0"; cx.fillText("⚑", c.x * sc - 4 * dp, c.y * sc + 4 * dp); cx.fillStyle = "#cbbd9f"; cx.fillText(c.name, c.x * sc - 4 * dp, c.y * sc + 18 * dp); }
  // range rings while editing
  if (mode === "edit") {
    cx.strokeStyle = "rgba(199,155,255,.35)"; cx.lineWidth = 1 * dp; cx.setLineDash([4 * dp, 4 * dp]);
    for (const n of S.nodes) if (n.role !== "run") { cx.beginPath(); cx.arc(n.x * sc, n.y * sc, rangeU() * sc, 0, 7); cx.stroke(); }
    cx.setLineDash([]);
  }
  // messages spreading out
  S.rings = S.rings.filter((g) => S.t - g.t0 < 4);
  for (const g of S.rings) { const a = (S.t - g.t0) / 4; if (a < 0) continue; cx.strokeStyle = g.col; cx.globalAlpha = (1 - a) * 0.8; cx.lineWidth = 2 * dp; cx.beginPath(); cx.arc(g.x * sc, g.y * sc, a * rangeU() * sc, 0, 7); cx.stroke(); }
  cx.globalAlpha = 1;
  // quick reports the console has
  cx.font = `600 ${12 * dp}px Rubik,sans-serif`;
  for (const r of Object.values(CPV.team)) if (r.note && r.noteXY) { cx.fillStyle = "#c79bff"; cx.fillText("▾ " + r.note, r.noteXY[0] * sc + 8 * dp, r.noteXY[1] * sc - 10 * dp); }
  for (const n of S.nodes) {
    const X = n.x * sc, Y = n.y * sc;
    if (n.role === "cp") { cx.fillStyle = "#ffd9a8"; cx.fillRect(X - 9 * dp, Y - 9 * dp, 18 * dp, 18 * dp); cx.fillStyle = "#15120e"; cx.fillRect(X - 4 * dp, Y - 4 * dp, 8 * dp, 8 * dp); }
    else if (n.role === "rep") {
      cx.fillStyle = n.on ? "#c79bff" : "#5a4f60"; cx.beginPath(); cx.moveTo(X, Y - 10 * dp); cx.lineTo(X + 9 * dp, Y); cx.lineTo(X, Y + 10 * dp); cx.lineTo(X - 9 * dp, Y); cx.fill();
      if (!n.on) { cx.strokeStyle = "#ff4d3d"; cx.lineWidth = 2 * dp; cx.beginPath(); cx.moveTo(X - 8 * dp, Y - 8 * dp); cx.lineTo(X + 8 * dp, Y + 8 * dp); cx.stroke(); }
    } else {
      const rad = (n.id === S.sel ? 9 : 7) * dp;
      cx.beginPath(); cx.arc(X, Y, rad, 0, 7);
      if (n.dead) { cx.strokeStyle = COL.OUT; cx.lineWidth = 2.5 * dp; cx.stroke(); }
      else { cx.fillStyle = COL[n.st] || COL.S1; cx.fill(); if (n.id === S.sel) { cx.strokeStyle = "#fff"; cx.lineWidth = 2 * dp; cx.stroke(); } }
      if (RTAG[n.job]) { cx.fillStyle = "#15120e"; cx.font = `700 ${10 * dp}px Rubik,sans-serif`; cx.textAlign = "center"; cx.fillText(RTAG[n.job], X, Y + 3.5 * dp); cx.textAlign = "start"; }
      if (n.help && (S.t * 2) % 2 < 1) { cx.strokeStyle = "#ff4d3d"; cx.lineWidth = 3 * dp; cx.beginPath(); cx.arc(X, Y, 16 * dp, 0, 7); cx.stroke(); }
    }
    cx.fillStyle = "#efe6d6"; cx.font = `600 ${13 * dp}px Rubik,sans-serif`; cx.fillText(n.name, X + 12 * dp, Y + 4 * dp);
  }
  $("air").innerHTML = `airtime <b>${S.air.toFixed(1)} s</b> · ${S.msgs} msgs`;
}

// ---------- map editing ----------
let tool = "move", drag = null;
const toolHints = { move: "Drag the command post, repeaters, checkpoints, dead spots and each person's start.", route: "Tap to add points to the chosen person's route. Their first point is where they start.",
  rep: "Tap where a repeater goes. Put real ones as high as you can.", cp: "Tap where a checkpoint goes.", zone: "Tap where the radios can't hear each other (behind a ridge, in a wash, among buildings). Drag its edge to resize it with Move.", erase: "Tap a repeater, checkpoint, dead spot or route point to remove it." };
function worldXY(e) { const r = cv.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H]; }
function pushUndo() { undoStack.push(JSON.stringify(C)); if (undoStack.length > 60) undoStack.shift(); }
function nearest(x, y, lim) {
  let best = null, bd = lim;
  const consider = (d, o) => { if (d < bd) { bd = d; best = o; } };
  consider(Math.hypot(C.cp.x - x, C.cp.y - y), { k: "cp", o: C.cp });
  C.reps.forEach((o, i) => consider(Math.hypot(o.x - x, o.y - y), { k: "rep", o, i }));
  C.cps.forEach((o, i) => consider(Math.hypot(o.x - x, o.y - y), { k: "chk", o, i }));
  C.zones.forEach((o, i) => { const d = Math.hypot(o.x - x, o.y - y); consider(Math.abs(d - o.r) < 10 ? 0.5 : d, { k: Math.abs(d - o.r) < 10 && d > 12 ? "zr" : "zone", o, i }); });
  C.people.forEach((p) => p.path.forEach((q, j) => { if (j === 0 || p.name === $("routeFor").value) consider(Math.hypot(q[0] - x, q[1] - y), { k: "pt", o: q, p, j }); }));
  return best;
}
cv.addEventListener("pointerdown", (e) => {
  const [x, y] = worldXY(e);
  if (mode === "run") {
    const n = runners().sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
    if (n && Math.hypot(n.x - x, n.y - y) < 30) select(n.id);
    return;
  }
  const who = C.people.find((p) => p.name === $("routeFor").value);
  if (tool === "move") { const n = nearest(x, y, 26); if (n) { pushUndo(); drag = n; cv.setPointerCapture(e.pointerId); } return; }
  pushUndo();
  if (tool === "route" && who) { if (who.path.length >= 40) return; who.path.push([x, y]); if (who.pace === 0) who.pace = 1; }
  else if (tool === "rep") { if (C.reps.length >= 8) return; C.reps.push({ name: "R" + (C.reps.length + 1), x, y }); }
  else if (tool === "cp") { if (C.cps.length >= 12) return; C.cps.push({ name: "Checkpoint " + (C.cps.length + 1), x, y }); }
  else if (tool === "zone") { if (C.zones.length >= 16) return; C.zones.push({ x, y, r: 55 }); }
  else if (tool === "erase") {
    const n = nearest(x, y, 26);
    if (!n || n.k === "cp") { undoStack.pop(); return; }
    if (n.k === "rep") C.reps.splice(n.i, 1);
    if (n.k === "chk") C.cps.splice(n.i, 1);
    if (n.k === "zone" || n.k === "zr") C.zones.splice(n.i, 1);
    if (n.k === "pt") { if (n.p.path.length > 1) n.p.path.splice(n.j, 1); else { undoStack.pop(); return; } }
    C.events = C.events.filter((ev) => EVT_WHO[ev.type] !== "r" || C.reps.some((r) => r.name === ev.who));
  }
  changed();
});
cv.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const [x, y] = worldXY(e), cxv = Math.max(0, Math.min(W, x)), cyv = Math.max(0, Math.min(H, y));
  if (drag.k === "pt") { drag.o[0] = cxv; drag.o[1] = cyv; }
  else if (drag.k === "zr") drag.o.r = Math.max(15, Math.min(200, Math.hypot(drag.o.x - x, drag.o.y - y)));
  else { drag.o.x = cxv; drag.o.y = cyv; }
  softRestart();
});
const endDrag = () => { if (drag) { drag = null; changed(); } };
cv.addEventListener("pointerup", endDrag);
cv.addEventListener("pointercancel", endDrag);
function softRestart() { const sel = S && S.sel; start(); if (sel && N(sel)) S.sel = sel; }

// ---------- the command post panel ----------
function drawCP() {
  const rows = runners().map((r) => {
    const v = CPV.team[r.name], st = v ? v.st : "?", age = v ? Math.max(0, Math.round((S.t - v.ts) / 60)) : null;
    const miss = S.roll && !S.roll.ans.has(r.name);
    const role = ROLES[r.job] && r.job !== "runner" ? `<span class="role">${esc(ROLES[r.job])}</span>` : "";
    return `<li data-id="${esc(r.id)}" class="${r.id === S.sel ? "sel" : ""} ${st === "HELP" || (miss && S.t - S.roll.at > 90) ? "hl" : ""}"><span class="dot" style="background:${COL[st] || COL.OUT}"></span>
    <span><span class="nm">${esc(r.name)}<em title="signed by their radio's key (an idea, not checked here)">✓</em>${role}</span><br><span class="meta">${v ? `${esc(lab(st))}${v.note ? " · " + esc(v.note) : ""} · ${age} min ago · ${v.hop} hop${v.hop === 1 ? "" : "s"}` : "not heard yet"}</span></span>
    <span class="meta">${S.roll ? (S.roll.ans.has(r.name) ? "answered" : "waiting") : ""}</span></li>`;
  }).join("");
  $("roster").innerHTML = rows || "<li>No one on the team yet: press Edit to add people.</li>";
  const medic = runners().some((r) => r.job === "medic");
  $("alerts").innerHTML = CPV.alerts.filter((a) => !a.done).map((a) => `<div class="alert ${a.kind === "q" ? "q" : ""}"><h3>${a.kind === "h" ? "NEED HELP" : "Report"} · ${esc(a.name)}</h3>
    <p>${esc(a.note)}${a.acks.length ? "<br>" + a.acks.map(esc).join(" · ") : ""}</p><div class="row">
    ${a.kind === "h" && !a.acks.some((x) => x.startsWith("Command post")) ? `<button data-ack="${esc(a.name)}">Acknowledge</button>` : ""}
    ${a.kind === "h" ? `<button data-send="${esc(a.name)}">Send nearest</button>${medic ? `<button data-send="${esc(a.name)}" data-medic="1">Send nearest medic</button>` : ""}` : ""}
    <button data-done="${esc(a.name)}" data-kind="${a.kind}">Close</button></div></div>`).join("");
}
function drawTally() {
  const all = runners().length, got = S.roll.ans.size;
  $("tally").hidden = false;
  $("tally").innerHTML = `<div class="meta" style="font-size:15px">Roll call #${S.roll.seq}: <b>${got} of ${all}</b> answered · ${Math.round(S.t - S.roll.at)} s</div><div class="bar"><i style="width:${all ? (got / all) * 100 : 0}%"></i></div>`;
  $("cpRe").hidden = got >= all || S.t - S.roll.at < 45;
}
$("roster").addEventListener("click", (e) => { const li = e.target.closest("li[data-id]"); if (li) select(li.dataset.id); });
$("alerts").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.ack) { transmit(N("CP"), `^K ${b.dataset.ack} ACK`, true); noteAck(b.dataset.ack, "CP", "ACK"); }
  if (b.dataset.send) {
    const v = N(b.dataset.send);
    const c = runners().filter((r) => r !== v && !r.help && !r.dead && (!b.dataset.medic || r.job === "medic")).sort((a, z) => d2(a, v) - d2(z, v))[0];
    if (c && v) { v.responder = c.name; noteAck(v.name, c.name, "ENRT"); later(4, () => goHelp(c, v)); }
  }
  if (b.dataset.done) CPV.alerts.forEach((a) => { if (a.name === b.dataset.done && a.kind === b.dataset.kind) a.done = true; });
  drawCP();
});
$("cpRoll").onclick = callRoll;
$("cpRe").onclick = () => { const miss = runners().filter((r) => !S.roll.ans.has(r.name)).map((r) => r.name); transmit(N("CP"), `^R ${S.roll.seq} ${miss.join(",")}`, true); };

// ---------- the handheld ----------
let banT;
function banner(k, t) { const b = $("ban"); b.className = "banner on " + k; b.textContent = t; clearTimeout(banT); banT = setTimeout(() => (b.className = "banner"), 9000); }
function drawButtons() {
  const sts = ["OK", "MOVE", "RALLY", "OUT"].concat(["S1", "S2", "S3"].filter((t) => C.labels[TOK.indexOf(t)]));
  $("sts").innerHTML = sts.map((s) => `<button data-st="${s}">${esc(lab(s))}</button>`).join("");
  $("pre").innerHTML = C.quick.map(([k, t]) => `<button data-pre="${esc(k)}">${esc(t)}</button>`).join("") || '<span style="font-size:14px;color:#9fb3c4">No quick reports set</span>';
}
$("sts").onclick = (e) => { const b = e.target.closest("button"); const me = N(S.sel); if (b && me && !me.dead && mode === "run") { sendStatus(me, b.dataset.st); drawDev(); } };
$("pre").onclick = (e) => { const b = e.target.closest("button"); const me = N(S.sel); if (b && me && !me.dead && mode === "run") { sendQuick(me, b.dataset.pre); drawDev(); } };
function drawDev() {
  const me = S.sel && N(S.sel);
  if (!me) { $("who").textContent = "nobody on the team yet"; $("mates").innerHTML = ""; return; }
  $("who").textContent = `${me.name}'s radio${ROLES[me.job] && me.job !== "runner" ? " · " + ROLES[me.job] : ""}`;
  $("sb1").textContent = "MC " + me.name + " · " + C.team;
  $("sb2").textContent = me.dead ? "battery flat" : ll(me.x, me.y).join(", ");
  for (const b of $("sts").children) b.classList.toggle("on", b.dataset.st === me.st);
  const mts = Object.entries(me.mates).filter(([n]) => n !== "CP");
  $("mates").innerHTML = mts.length ? mts.map(([n, v]) => `<li><span class="dot" style="background:${COL[v.st] || COL.OUT}"></span><b>${esc(n)}</b><span>${esc(lab(v.st))} · ${dist(me, v.xy)} · ${Math.round((S.t - v.ts) / 60)} min</span></li>`).join("") : "<li>Nobody heard yet</li>";
}
function select(id) { S.sel = id; $("ban").className = "banner"; drawDev(); drawCP(); }
const helpBtn = $("help"), fill = helpBtn.querySelector("i");
let hold = null;
const startHold = (e) => {
  e.preventDefault();
  if (mode !== "run" || hold) return;
  const t0 = performance.now();
  hold = setInterval(() => { const p = (performance.now() - t0) / 1500; fill.style.width = Math.min(100, p * 100) + "%"; if (p >= 1) { stopHold(); const me = N(S.sel); if (me) { sendHelp(me, "pressed on handheld"); drawDev(); } } }, 30);
};
const stopHold = () => { clearInterval(hold); hold = null; fill.style.width = "0"; };
helpBtn.addEventListener("pointerdown", startHold);
["pointerup", "pointerleave", "pointercancel"].forEach((x) => helpBtn.addEventListener(x, stopHold));
helpBtn.addEventListener("keydown", (e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) startHold(e); });
helpBtn.addEventListener("keyup", stopHold);

// ---------- the log ----------
function logLine(who, line, cls, reach, lost) {
  const li = document.createElement("li");
  li.innerHTML = `<span class="t">${hms(S.t)}</span><span class="w">${esc(who)}</span><span class="l ${cls} ${line.startsWith("^H") ? "h" : ""}">${esc(line)}${cls === "nw" ? " · new" : ""}</span><span class="r ${lost ? "lost" : ""}">${esc(reach)}</span>`;
  $("log").prepend(li);
  while ($("log").children.length > 250) $("log").lastChild.remove();
}

// ---------- the drill report ----------
function drawTl() {
  $("tl").innerHTML = C.events.length ? C.events.map((e, i) => `<li class="${S.fired.has(i) ? "done" : ""}"><span class="mono">${ms(e.t)}</span><span>${S.fired.has(i) ? "✓" : "·"}</span><span>${esc(EVT[e.type])}${e.who ? ": " + esc(e.who) : ""}${e.note ? " · " + esc(e.type === "quick" ? qtext(e.note) : e.note) : ""}</span></li>`).join("") : "<li><span></span><span></span><span>No events yet: add some on the Scenario tab.</span></li>";
}
function drawReport() {
  const R = S.rep, figs = [], fx = [];
  if (!S.drill) { $("repSub").textContent = "press Play drill to start one"; $("figs").innerHTML = ""; $("findings").innerHTML = ""; return; }
  $("repSub").textContent = `${ms(S.t - S.t0)} into the drill`;
  const acked = R.helps.filter((h) => h.ack);
  if (R.helps.length) {
    const avg = acked.length ? acked.reduce((s, h) => s + h.ack - h.at, 0) / acked.length : null;
    figs.push([avg === null ? "none yet" : ms(avg), "to answer a call for help", avg === null ? "bad" : avg < 60 ? "good" : avg < 180 ? "mid" : "bad"]);
    const arr = R.helps.filter((h) => h.arrive);
    if (arr.length) figs.push([ms(arr.reduce((s, h) => s + h.arrive - h.at, 0) / arr.length), "until a teammate reached them", "mid"]);
    for (const h of R.helps) fx.push(h.ack ? `${h.who}'s call for help was answered after ${ms(h.ack - h.at)} by ${h.by}${h.arrive ? `, and ${h.arriver} reached them ${ms(h.arrive - h.at)} after the call` : ""}.` : `${h.who}'s call for help has had no answer yet${S.t - h.at > 90 ? ": who watches the console, and who goes?" : "."}`);
  }
  const all = runners().length;
  for (const r of R.rolls) {
    const missing = runners().filter((p) => !r.ans.has(p.name)).map((p) => p.name);
    if (S.t - r.at > 70 && all) fx.push(missing.length ? `Roll call #${r.seq}: ${missing.join(", ")} didn't answer.${missing.some((n) => N(n).dead) ? " A flat battery looks the same as a lost person: carry spares and agree a check-in time." : ""}` : `Roll call #${r.seq}: everyone answered, the last after ${ms(Math.max(...r.ans.values()) - r.at)}.`);
  }
  if (R.rolls.length) { const r = R.rolls[R.rolls.length - 1]; figs.push([`${r.ans.size}/${all}`, `answered roll call #${r.seq}`, r.ans.size === all ? "good" : r.ans.size >= all - 1 ? "mid" : "bad"]); }
  if (R.sent) {
    figs.push([String(R.nobody), "messages nobody heard", R.nobody ? "bad" : "good"]);
    figs.push([Math.round((R.missed / R.sent) * 100) + "%", "messages someone missed", R.missed / R.sent < 0.15 ? "good" : R.missed / R.sent < 0.35 ? "mid" : "bad"]);
    if (R.nobody) fx.push(`${R.nobody} message${R.nobody === 1 ? "" : "s"} reached nobody. Find where on the map: a repeater higher up, or a rule to walk back into range, would fix it.`);
  }
  const el = S.t - S.t0;
  if (el > 30) figs.push([((S.air / el) * 100).toFixed(1) + "%", "of the channel in use", S.air / el < 0.1 ? "good" : S.air / el < 0.25 ? "mid" : "bad"]);
  const down = S.nodes.filter((n) => n.role === "rep" && !n.on).map((n) => n.name);
  if (down.length) fx.push(`${down.join(", ")} ${down.length === 1 ? "is" : "are"} down. Watch who drops off the console.`);
  $("figs").innerHTML = figs.map(([v, t, c]) => `<div class="fig ${c}"><b>${esc(v)}</b><span>${esc(t)}</span></div>`).join("");
  $("findings").innerHTML = fx.map((f) => `<li>${esc(f)}</li>`).join("") || "<li>The drill is running: what happens shows here.</li>";
}

// ---------- the editor ----------
function changed() { renderEditor(); softRestart(); drawButtons(); }
function commit(fn) { pushUndo(); fn(); C = sanitize(C); changed(); }
const opt = (v, t, sel) => `<option value="${esc(v)}" ${sel ? "selected" : ""}>${esc(t)}</option>`;
function renderEditor() {
  $("eName").value = C.name; $("eTeam").value = C.team;
  $("eRunners").innerHTML = C.people.map((p, i) => `<div class="row2"><input type="text" data-i="${i}" data-f="name" value="${esc(p.name)}" maxlength="16" aria-label="Name"><select data-i="${i}" data-f="role" aria-label="Role">${Object.entries(ROLES).map(([k, v]) => opt(k, v, p.role === k)).join("")}</select><select data-i="${i}" data-f="pace" aria-label="Pace">${[[0, "stays"], [0.6, "slow"], [1, "walk"], [1.5, "brisk"], [3, "bike"], [4, "vehicle"]].map(([v, t]) => opt(v, t, Math.abs(p.pace - v) < 0.26 || (v === 4 && p.pace > 3.5))).join("")}</select><button class="x" data-del="${i}" aria-label="Remove ${esc(p.name)}">✕</button></div>`).join("");
  $("eLabels").innerHTML = TOK.map((t, i) => `<label>${t === "S1" || t === "S2" || t === "S3" ? "Extra button " + t.slice(1) : "Button " + (i + 1)} <span class="mono">(${t})</span><input type="text" data-l="${i}" maxlength="10" value="${esc(C.labels[i])}" placeholder="${i < 4 ? t : "not shown"}"></label>`).join("");
  $("eQuick").innerHTML = C.quick.map(([k, t], i) => `<div class="row4"><input type="text" data-q="${i}" data-f="t" maxlength="18" value="${esc(t)}" aria-label="Button text"><input type="text" data-q="${i}" data-f="k" maxlength="8" value="${esc(k)}" class="mono" aria-label="Word on the air"><button class="x" data-qdel="${i}" aria-label="Remove">✕</button></div>`).join("");
  $("addQuick").hidden = C.quick.length >= 8;
  $("eTerrain").value = C.terrain;
  $("eKm").value = C.mapKm; $("eKmV").textContent = C.mapKm + " km";
  $("eRange").value = C.rangeM; $("eRangeV").textContent = (C.rangeM / 1000).toFixed(1) + " km";
  $("eLoss").value = C.loss; $("eLossV").textContent = C.loss + "%";
  $("eReps").innerHTML = C.reps.map((r, i) => `<div class="row4" style="grid-template-columns:minmax(0,1fr) 44px"><input type="text" data-rep="${i}" maxlength="20" value="${esc(r.name)}" aria-label="Repeater name"><button class="x" data-repdel="${i}" aria-label="Remove">✕</button></div>`).join("") || "<p>None: everyone must hear the command post directly.</p>";
  $("eCps").innerHTML = C.cps.map((r, i) => `<div class="row4" style="grid-template-columns:minmax(0,1fr) 44px"><input type="text" data-chk="${i}" maxlength="20" value="${esc(r.name)}" aria-label="Checkpoint name"><button class="x" data-chkdel="${i}" aria-label="Remove">✕</button></div>`).join("") || "<p>None yet.</p>";
  const people = C.people.map((p) => p.name), reps = C.reps.map((r) => r.name);
  $("eEvents").innerHTML = C.events.map((e, i) => {
    const whoList = EVT_WHO[e.type] === "p" ? people : EVT_WHO[e.type] === "r" ? reps : [];
    const note = e.type === "quick" ? `<select data-e="${i}" data-f="note" class="nt" aria-label="Which report">${C.quick.map(([k, t]) => opt(k, t, e.note === k)).join("")}</select>`
      : e.type === "status" ? `<select data-e="${i}" data-f="note" class="nt" aria-label="Which status">${TOK.slice(0, 4).map((t) => opt(t, lab(t), e.note === t)).join("")}</select>`
      : `<input type="text" class="nt" data-e="${i}" data-f="note" maxlength="40" value="${esc(e.note)}" aria-label="Note" ${e.type === "help" ? "" : "disabled"}>`;
    return `<div class="row3"><input type="text" class="mono" data-e="${i}" data-f="t" value="${ms(e.t)}" aria-label="Time"><select data-e="${i}" data-f="type" aria-label="What">${Object.entries(EVT).map(([k, v]) => opt(k, v, e.type === k)).join("")}</select>
      <select data-e="${i}" data-f="who" aria-label="Who" ${whoList.length ? "" : "disabled"}>${whoList.map((n) => opt(n, n, e.who === n)).join("")}</select>${note}<button class="x" data-edel="${i}" aria-label="Remove">✕</button></div>`;
  }).join("");
  const rf = $("routeFor"), was = rf.value;
  rf.innerHTML = C.people.map((p) => opt(p.name, p.name, p.name === was)).join("");
  if (!C.people.some((p) => p.name === was) && C.people[0]) rf.value = C.people[0].name;
}
$("p-team").addEventListener("change", (e) => {
  const t = e.target, i = +t.dataset.i;
  if (t.id === "eName") commit(() => (C.name = t.value));
  else if (t.id === "eTeam") commit(() => (C.team = t.value));
  else if (t.dataset.f) commit(() => {
    const p = C.people[i];
    if (t.dataset.f === "name") { const old = p.name; p.name = t.value; C.events.forEach((ev) => { if (ev.who === old && EVT_WHO[ev.type] === "p") ev.who = t.value; }); }
    if (t.dataset.f === "role") p.role = t.value;
    if (t.dataset.f === "pace") p.pace = +t.value;
  });
});
$("p-team").addEventListener("click", (e) => { const b = e.target.closest("[data-del]"); if (b) commit(() => { const n = C.people[+b.dataset.del].name; C.people.splice(+b.dataset.del, 1); C.events = C.events.filter((ev) => ev.who !== n || EVT_WHO[ev.type] !== "p"); }); });
$("addRunner").onclick = () => { if (C.people.length >= 12) return; commit(() => C.people.push({ name: "Runner " + (C.people.length + 1), role: "runner", pace: 1, path: [[C.cp.x + 25, C.cp.y - 10]] })); $("routeFor").value = C.people[C.people.length - 1].name; setTool("route"); };
$("p-buttons").addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset.l) commit(() => (C.labels[+t.dataset.l] = t.value));
  if (t.dataset.q) commit(() => { const q = C.quick[+t.dataset.q]; if (t.dataset.f === "t") { q[1] = t.value; if (!q[0] || q[0] === "NOTE") q[0] = word(t.value.split(" ").pop(), "NOTE"); } else q[0] = word(t.value, q[0]); });
});
$("p-buttons").addEventListener("click", (e) => { const b = e.target.closest("[data-qdel]"); if (b) commit(() => C.quick.splice(+b.dataset.qdel, 1)); });
$("addQuick").onclick = () => commit(() => C.quick.push(["NOTE", "New report"]));
$("p-radio").addEventListener("input", (e) => {
  if (e.target.id === "eKm") $("eKmV").textContent = e.target.value + " km";
  if (e.target.id === "eRange") $("eRangeV").textContent = (e.target.value / 1000).toFixed(1) + " km";
  if (e.target.id === "eLoss") $("eLossV").textContent = e.target.value + "%";
});
$("p-radio").addEventListener("change", (e) => {
  const t = e.target;
  if (t.id === "eTerrain") commit(() => (C.terrain = t.value));
  if (t.id === "eKm") commit(() => (C.mapKm = +t.value));
  if (t.id === "eRange") commit(() => (C.rangeM = +t.value));
  if (t.id === "eLoss") commit(() => (C.loss = +t.value));
  if (t.dataset.rep) commit(() => { const r = C.reps[+t.dataset.rep], old = r.name; r.name = t.value || old; C.events.forEach((ev) => { if (ev.who === old && EVT_WHO[ev.type] === "r") ev.who = r.name; }); });
  if (t.dataset.chk) commit(() => (C.cps[+t.dataset.chk].name = t.value || C.cps[+t.dataset.chk].name));
});
$("p-radio").addEventListener("click", (e) => {
  const b = e.target.closest("[data-repdel],[data-chkdel]");
  if (!b) return;
  if (b.dataset.repdel) commit(() => { const n = C.reps[+b.dataset.repdel].name; C.reps.splice(+b.dataset.repdel, 1); C.events = C.events.filter((ev) => ev.who !== n || EVT_WHO[ev.type] !== "r"); });
  if (b.dataset.chkdel) commit(() => C.cps.splice(+b.dataset.chkdel, 1));
});
const parseT = (s) => { const m = String(s).trim().match(/^(\d{1,3})(?::(\d{1,2}))?$/); return m ? (+m[1]) * 60 + (+(m[2] || 0)) : null; };
$("p-scen").addEventListener("change", (e) => {
  const t = e.target, i = +t.dataset.e;
  if (!t.dataset.f) return;
  commit(() => {
    const ev = C.events[i];
    if (t.dataset.f === "t") { const v = parseT(t.value); if (v !== null) ev.t = v; }
    if (t.dataset.f === "type") {
      ev.type = t.value; ev.note = "";
      ev.who = EVT_WHO[ev.type] === "p" ? (C.people.some((p) => p.name === ev.who) ? ev.who : (C.people[0] || {}).name || "") : EVT_WHO[ev.type] === "r" ? (C.reps[0] || {}).name || "" : "";
      if (ev.type === "quick") ev.note = (C.quick[0] || ["HERE"])[0];
      if (ev.type === "status") ev.note = "MOVE";
    }
    if (t.dataset.f === "who") ev.who = t.value;
    if (t.dataset.f === "note") ev.note = t.value;
  });
});
$("p-scen").addEventListener("click", (e) => { const b = e.target.closest("[data-edel]"); if (b) commit(() => C.events.splice(+b.dataset.edel, 1)); });
$("addEvent").onclick = () => commit(() => { const lastT = C.events.length ? C.events[C.events.length - 1].t + 60 : 60; C.events.push({ t: lastT, type: "help", who: (C.people[0] || {}).name || "", note: "" }); });
$("tabs").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  for (const x of $("tabs").children) x.setAttribute("aria-pressed", x === b);
  document.querySelectorAll(".pane").forEach((p) => p.classList.toggle("on", p.id === "p-" + b.dataset.p));
};
function setTool(t) { tool = t; for (const b of $("tool").children) b.setAttribute("aria-pressed", b.dataset.t === t); $("toolHint").textContent = toolHints[t]; }
$("tool").onclick = (e) => { const b = e.target.closest("button"); if (b) setTool(b.dataset.t); };
$("routeFor").onchange = () => draw();
$("clearRoute").onclick = () => { const p = C.people.find((p) => p.name === $("routeFor").value); if (p) commit(() => { p.path = [p.path[0]]; }); };
$("undo").onclick = () => { const s = undoStack.pop(); if (s) { C = sanitize(JSON.parse(s)); changed(); } };

// ---------- modes, presets, the drill ----------
function setMode(m) {
  mode = m;
  document.body.classList.toggle("edit", m === "edit");
  $("mRun").setAttribute("aria-pressed", m === "run"); $("mEdit").setAttribute("aria-pressed", m === "edit");
  if (m === "edit") { renderEditor(); softRestart(); } else start();
}
$("mRun").onclick = () => setMode("run");
$("mEdit").onclick = () => setMode("edit");
$("drill").onclick = () => { if (mode !== "run") setMode("run"); start(); S.drill = true; logLine("Drill", "Drill started: " + C.name, "ev", "", false); drawReport(); };
$("play").onclick = () => { S.play = !S.play; $("play").textContent = S.play ? "Pause" : "Play"; };
$("preset").innerHTML = Object.entries(PRESET_NAMES).map(([k, v]) => opt(k, v, k === "sar")).join("") + '<option value="" disabled>──────</option>' + opt("blank", "Blank: build your own", false);
$("preset").onchange = () => {
  const k = $("preset").value;
  pushUndo();
  C = sanitize(k === "blank" ? { name: "My team", team: "My-Team", terrain: "flat", mapKm: 3, rangeM: 1500, loss: 8, quick: DEFQ, cp: { x: 500, y: 320 }, reps: [], cps: [], zones: [], people: [{ name: "Runner 1", role: "runner", pace: 1, path: [[540, 320]] }], events: [] } : clone(PRESETS[k]));
  changed();
  if (k === "blank") setMode("edit");
};

// ---------- save and share ----------
const b64u = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
async function pack(o) {
  const j = new TextEncoder().encode(JSON.stringify(o));
  if (window.CompressionStream) { const buf = await new Response(new Blob([j]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer(); return "z" + b64u(new Uint8Array(buf)); }
  return "j" + b64u(j);
}
async function unpack(s) {
  if (s.length > 60000) throw new Error("too long");
  const kind = s[0], bytes = unb64u(s.slice(1));
  let txt;
  if (kind === "z") {
    const out = new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")));
    const buf = await out.arrayBuffer();
    if (buf.byteLength > 200000) throw new Error("too big");
    txt = new TextDecoder().decode(buf);
  } else if (kind === "j") txt = new TextDecoder().decode(bytes);
  else throw new Error("unknown link");
  return sanitize(JSON.parse(txt));
}
const say = (t) => ($("shareMsg").textContent = t);
$("copyLink").onclick = async () => {
  const url = location.href.split("#")[0] + "#s=" + (await pack(C));
  $("linkOut").value = url;
  try { await navigator.clipboard.writeText(url); say("Link copied. It holds the whole setup and nothing else."); } catch (e) { say("Copy the link from the box above."); $("linkOut").select(); }
};
$("dlFile").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(C, null, 1)], { type: "application/json" }));
  a.download = (C.name.replace(/[^\w -]/g, "").trim() || "chasqui-setup") + ".chasqui.json";
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
$("upFile").onchange = async () => {
  const f = $("upFile").files[0];
  if (!f) return;
  try { if (f.size > 200000) throw new Error("too big"); pushUndo(); C = sanitize(JSON.parse(await f.text())); changed(); say(`Opened "${C.name}".`); } catch (e) { say("That file isn't a Chasqui simulator setup."); }
  $("upFile").value = "";
};
const KEY = "hx-chasqui-setups";
const store = () => { try { const o = JSON.parse(localStorage.getItem(KEY) || "{}"); return o && typeof o === "object" ? o : {}; } catch (e) { return {}; } };
function drawMine() { const o = store(); $("mine").innerHTML = Object.keys(o).map((k) => opt(k, k, false)).join("") || '<option value="">Nothing saved yet</option>'; }
$("saveHere").onclick = () => { try { const o = store(); o[C.name] = C; localStorage.setItem(KEY, JSON.stringify(o)); drawMine(); $("mine").value = C.name; say(`Saved "${C.name}" in this browser.`); } catch (e) { say("This browser won't save here: use a link or a file."); } };
$("loadMine").onclick = () => { const o = store()[$("mine").value]; if (!o) return; try { pushUndo(); C = sanitize(o); changed(); say(`Opened "${C.name}".`); } catch (e) { say("That saved setup couldn't be read."); } };
$("delMine").onclick = () => { try { const o = store(); delete o[$("mine").value]; localStorage.setItem(KEY, JSON.stringify(o)); drawMine(); } catch (e) {} };

// ---------- go ----------
const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
Object.assign(COL, { OK: css("--ok"), MOVE: css("--move"), RALLY: css("--rally"), HELP: css("--help"), OUT: css("--out"), S1: "#9ad1ff", S2: "#9ad1ff", S3: "#9ad1ff" });
async function boot() {
  const m = location.hash.match(/^#s=([\w-]+)$/);
  if (m) { try { C = await unpack(m[1]); $("preset").insertAdjacentHTML("afterbegin", opt("", "Shared: " + C.name, true)); } catch (e) { C = sanitize(clone(PRESETS.sar)); } }
  drawButtons(); drawMine(); renderEditor(); setTool("move"); start(); fit();
  if (m) logLine("Drill", "Opened a shared setup: " + C.name, "ev", "", false);
  requestAnimationFrame(tick);
}
setInterval(() => { if (S) { drawCP(); drawDev(); if (S.drill) drawReport(); } }, 1000);
document.fonts && document.fonts.ready.then(() => paintTerrain(true));
boot();
}
