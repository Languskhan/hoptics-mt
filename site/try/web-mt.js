// The Hoptics MT web page demo: the real dashboard (web/hoptics.html) talking to the Hoptics MT demo running in this
// browser tab instead of a radio. The radio's web server is replaced by answers from the demo module (the same code
// that builds them on the radio), so the nodes, chat and numbers match the Try page's screens. Nothing leaves the
// page: requests the radio would answer are answered here, and nothing else is let through. MIT licence.
"use strict";
(() => {
  const asked = new URLSearchParams(location.search).get("board");
  const board = ["v4kit", "v4r8kit", "tdeck", "m9", "g2"].includes(asked) ? asked : "v4r8kit";
  const WASM = `wasm/hx-mt-${board}.wasm`;
  // the header shows this board's drawing (the page was made with the V4-R8 kit's)
  const ART = { v4kit: "v4kit-thumb", v4r8kit: "v4r8kit-thumb", tdeck: "tdeck-thumb", m9: "m9", g2: "g2" }[board];
  document.addEventListener("DOMContentLoaded", () => { const p = document.querySelector(".devpic"); if (p) p.src = `../img/radios/${ART}.svg`; });
  const td = new TextDecoder(), te = new TextEncoder();
  let ex = null, mem = null, t0 = 0;
  const ready = (async () => {
    const wasi = {
      fd_write: (fd, iov, n, out) => { const v = new DataView(mem.buffer); let t = 0; for (let i = 0; i < n; i++) t += v.getUint32(iov + i * 8 + 4, true); v.setUint32(out, t, true); return 0; },
      fd_close: () => 0, fd_seek: () => 70,
      clock_time_get: (id, prec, out) => { new DataView(mem.buffer).setBigUint64(out, BigInt(Date.now()) * 1000000n, true); return 0; },
    };
    const r = await fetch(new URL(WASM, document.baseURI), { credentials: "omit" });
    const { instance } = await WebAssembly.instantiate(await r.arrayBuffer(), { wasi_snapshot_preview1: wasi, hx: { tile: () => 0 } });
    ex = instance.exports; mem = ex.memory;
    ex._initialize();
    const tz = Math.max(-12, Math.min(14, Math.round(-new Date().getTimezoneOffset() / 60)));
    const w = board === "tdeck" || board === "m9" ? 320 : 240;
    if (!ex.hx_init(0, w, 560 - w, (crypto.getRandomValues(new Uint32Array(1))[0] >>> 0) || 1, tz)) throw new Error("demo didn't start");
    t0 = performance.now();
    const step = () => { try { ex.hx_frame((performance.now() - t0) >>> 0); } catch (e) { clearInterval(timer); } };
    const timer = setInterval(step, 100);
    // the radio has been on a while: run its boot straight away
    for (let i = 0; i < 40; i++) { t0 -= 100; step(); }
  })();

  function call(what, body) {
    const b = te.encode(body || "");
    const p = ex.hx_web_in(b.length);
    if (!p) return [413, '{"error":"Too much at once"}'];
    new Uint8Array(mem.buffer, p, b.length).set(b);
    const st = ex.hx_web(what);
    return [st, td.decode(new Uint8Array(mem.buffer, ex.hx_web_out(), ex.hx_web_len()))];
  }
  const json = (status, text) => new Response(text, { status, headers: { "Content-Type": "application/json" } });
  let signedIn = false;
  let alerts = { set: false, ntfy: false, hint: "", flags: 1 | 2 | 4, batt: 20, quiet: 24, tlo: 0, thi: 40, queued: 0, today: 0, err: "" };
  const realFetch = window.fetch.bind(window);

  window.fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input.url, location.href);
    const method = ((init && init.method) || "GET").toUpperCase();
    const body = init && typeof init.body === "string" ? init.body : "";
    // only what the radio's web server would answer is answered here; anything else goes the normal way, which the
    // page's CSP keeps to this site
    const path = url.pathname;
    if (url.origin !== location.origin || !(path === "/json/hoptics" || path.startsWith("/hoptics/"))) return realFetch(input, init);
    await ready;
    if (path === "/hoptics/login" && method === "POST") {
      if (!/^\d{6}$/.test(body.trim())) return json(401, '{"error":"That PIN didn\'t work"}');
      signedIn = true;
      return json(200, '{"ok":1}');
    }
    if (path === "/hoptics/logout") { signedIn = false; return json(200, '{"ok":1}'); }
    if (!signedIn) return json(401, '{"error":"Sign in"}');
    if (path === "/json/hoptics") return json(...call(0));
    if (path === "/hoptics/settings" && method === "GET") return json(...call(url.searchParams.get("part") === "schema" ? 1 : 2));
    if (path === "/hoptics/settings" && method === "POST") {
      if (body.startsWith("W\t") || body.startsWith("U\t") || body.startsWith("C\t")) return json(200, '{"ok":1,"id":1}');
      return json(...call(4, body));
    }
    if (path === "/hoptics/send" && method === "POST") return json(...call(3, body));
    if (path === "/hoptics/act" && method === "POST") return json(...call(5, body));
    if (path === "/hoptics/alerts" && method === "GET") return json(200, JSON.stringify(alerts));
    if (path === "/hoptics/alerts" && method === "POST") {
      const f = Object.fromEntries(body.split("\n").map((l) => l.split("\t")).filter((p) => p.length === 2));
      if (f.flags) alerts.flags = Math.max(0, Math.min(255, +f.flags || 0));
      return json(200, '{"ok":1}');
    }
    if (path === "/hoptics/update" && method === "GET") return json(200, '{"state":"","kb":0,"bid":"demo","app":"","slot":"ota_0","trial":false}');
    if (path === "/hoptics/update") return json(403, '{"error":"This is a demo: there is no radio to update."}');
    return json(404, '{"error":"Not in the demo"}');
  };
})();
