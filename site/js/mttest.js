// Test build flasher: the newest pull-request build, from the repository's mt-test branch (see build.yml)
"use strict";
(() => {
  const RAW = "https://raw.githubusercontent.com/Languskhan/hoptics-mt/mt-test/";
  const sel = document.getElementById("board"), btn = document.getElementById("install"), src = document.getElementById("src");
  const set = () => { const b = sel.value; if (!/^hoptics-mt-[a-z0-9-]+$/.test(b)) return; btn.setAttribute("manifest", RAW + b + "/" + b + "/manifest.json"); };
  sel.addEventListener("change", set); set();
  fetch(RAW + "SOURCE_COMMIT", { cache: "no-store" }).then(r => r.ok ? r.text() : Promise.reject())
    .then(t => { const c = t.trim(); src.textContent = /^[0-9a-f]{40}$/.test(c) ? "Build: commit " + c.slice(0, 7) : "Build: unknown"; })
    .catch(() => { src.textContent = "Build: couldn't check"; });
})();
