/* site.js: shared by every public page.
 * Loads products.json once, applies branding (name, logo, favicon) and, when the
 * owner has switched maintenance mode on, replaces the whole page with a
 * "back soon" screen. Pages wait for window.siteReady. */
(function () {
  'use strict';
  const q = s => document.querySelector(s), qa = s => document.querySelectorAll(s);

  function setFavicon(href) {
    let l = q('link[rel~="icon"]');
    if (!l) { l = document.createElement('link'); l.rel = 'icon'; document.head.appendChild(l); }
    l.type = 'image/png'; l.href = href;
  }

  function brand(s) {
    const name = s.name || 'SHOP';
    qa('.shop-name').forEach(el => { el.textContent = name; });
    const mark = q('#logoMark');
    if (mark && s.logo) {
      mark.textContent = '';
      const im = new Image(); im.src = s.logo; im.alt = name;
      mark.appendChild(im); mark.classList.add('has-img');
      if (s.hideName) qa('.logo .brand').forEach(el => { el.hidden = true; });
    }
    if (s.favicon) setFavicon(s.favicon);
  }

  async function fetchConfig() {
    const r = await fetch('products.json?v=' + Date.now());
    if (!r.ok) throw new Error(r.status);
    return r.json();
  }

  function maintenance(s) {
    const m = s.maintenance || {};
    document.body.classList.add('maint-on');
    document.title = (s.name || 'Shop') + ' | Back soon';
    let el = q('#maint');
    if (!el) { el = document.createElement('div'); el.id = 'maint'; document.body.appendChild(el); }
    el.textContent = '';
    const card = document.createElement('div'); card.className = 'mcard';
    if (s.logo) { const im = new Image(); im.src = s.logo; im.alt = ''; im.className = 'mlogo'; card.appendChild(im); }
    else { const mk = document.createElement('div'); mk.className = 'mmark'; mk.textContent = '🛠️'; card.appendChild(mk); }
    const h = document.createElement('h1'); h.textContent = "We'll be right back"; card.appendChild(h);
    const p = document.createElement('p');
    p.textContent = (m.message || '').trim() || 'The shop is temporarily offline for maintenance. Please check back soon.';
    card.appendChild(p);
    const n = document.createElement('div'); n.className = 'mname'; n.textContent = s.name || ''; card.appendChild(n);
    el.appendChild(card);
    // reopen automatically once maintenance is switched off
    clearInterval(maintenance.t);
    maintenance.t = setInterval(async () => {
      try { const d = await fetchConfig(); if (!(d.shop && d.shop.maintenance && d.shop.maintenance.enabled)) location.reload(); } catch (e) {}
    }, 60000);
  }

  window.siteReady = (async () => {
    let data = { shop: {}, products: [] };
    try { data = await fetchConfig(); } catch (e) { console.error('Could not load products.json', e); }
    data.shop = data.shop || {}; data.products = data.products || [];
    brand(data.shop);
    const m = !!(data.shop.maintenance && data.shop.maintenance.enabled);
    if (m) maintenance(data.shop);
    document.documentElement.classList.remove('pre');
    return { data, maintenance: m };
  })();
})();
