// Runs before the page paints: put back the theme and firmware the visitor picked last time.
(() => {
  const d = document.documentElement;
  d.classList.add('js'); // tab groups show one part at a time only when scripts run
  try {
    const t = localStorage.getItem('hoptics-theme'), f = localStorage.getItem('hoptics-fw');
    if (/^(midnight|daylight|nightred|amber)$/.test(t || '')) d.dataset.theme = t;
    if (/^(mt|mc)$/.test(f || '') && !d.hasAttribute('data-fw-lock')) d.dataset.fw = f;
  } catch (e) { /* storage blocked: use the defaults */ }
  if (!d.dataset.theme) d.dataset.theme = 'midnight';
  if (!d.dataset.fw) d.dataset.fw = 'mt';
})();
