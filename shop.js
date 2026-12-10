const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ICONS = {'GPUs':'🎮','CPUs':'🧠','Motherboards':'🔌','RAM':'💾','Storage':'💽','Cooling':'❄️','Cases & PSUs':'🖥️','Peripherals':'⌨️','Prebuilt PCs':'🖥️'};
const DEFAULT_ABOUT = "We're a small, Pakistan-based shop for PC parts, prebuilt computers and accessories. We started because buying hardware shouldn't mean guessing whether a listing is honest. Every item we sell is checked, described plainly and backed by real support.\n\nWhether you're upgrading a single part or building a whole rig, message us. We're happy to help you get the right thing for your budget.";

let DATA = { shop: {}, products: [] };
let cat = 'All', query = '', sort = 'default';
let cart = {};
try { cart = JSON.parse(localStorage.getItem('cart') || '{}'); } catch (e) {}

const money = n => (DATA.shop.currency || 'Rs') + ' ' + Number(n).toLocaleString('en-US');
const icon = c => ICONS[c] || '📦';
const gallery = p => [p.image, ...(Array.isArray(p.images) ? p.images : [])].filter(Boolean);
const thumb = p => p.image ? `<img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy">` : icon(p.category);
const waNum = () => String(DATA.shop.whatsapp || '').replace(/\D/g, '');
const waLink = text => waNum() ? `https://wa.me/${waNum()}` + (text ? `?text=${encodeURIComponent(text)}` : '') : '';

async function load() {
  const r = await window.siteReady;
  DATA = r.data;
  if (r.maintenance) return;                       // site.js is showing the maintenance screen
  const s = DATA.shop;
  document.title = `${s.name || 'Shop'} | PC Parts, Gaming PCs & Accessories`;
  $('#footTag').textContent = s.tagline || '';
  $('#yr').textContent = new Date().getFullYear();
  document.querySelectorAll('[data-wa]').forEach(a => {
    const l = waLink(a.dataset.wa);
    if (l) { a.href = l; a.target = '_blank'; a.rel = 'noopener'; } else a.hidden = true;
  });
  fillAbout(); fillContact();
  Object.keys(cart).forEach(id => { if (!DATA.products.find(p => p.id === id)) delete cart[id]; });
  renderCats(); renderChips(); renderGrid(); renderCart(); routeHash();
}

function fillAbout() {
  const txt = (DATA.shop.about || '').trim() || DEFAULT_ABOUT;
  $('#aboutText').innerHTML = txt.split(/\n{2,}/).map(p => `<p>${esc(p.trim())}</p>`).join('');
}

function fillContact() {
  const s = DATA.shop, cards = [];
  if (waNum()) cards.push(`<div class="ccard"><div class="ic">💬</div><h3>WhatsApp</h3><p>The fastest way to reach us. Ask about a product, get build advice or place an order.</p><a class="btn wa-btn" data-wa="Hi! I have a question." target="_blank" rel="noopener" href="${esc(waLink('Hi! I have a question.'))}">Chat on +${esc(waNum())}</a></div>`);
  if (s.email) cards.push(`<div class="ccard"><div class="ic">✉️</div><h3>Email</h3><p>Prefer email? Send us your question and we'll reply as soon as we can.</p><a class="link" href="mailto:${esc(s.email)}">${esc(s.email)}</a></div>`);
  if (s.hours) cards.push(`<div class="ccard"><div class="ic">🕒</div><h3>Opening hours</h3><p>${esc(s.hours)}</p></div>`);
  if (s.city) cards.push(`<div class="ccard"><div class="ic">📍</div><h3>Based in</h3><p>${esc(s.city)}. We deliver free all over Pakistan.</p></div>`);
  $('#contactGrid').innerHTML = cards.join('') || '<div class="ccard"><div class="ic">💬</div><h3>Contact us</h3><p>Contact details are coming soon.</p></div>';
}

function renderCats() {
  const counts = {};
  DATA.products.forEach(p => { counts[p.category] = (counts[p.category] || 0) + 1; });
  const order = [...(DATA.shop.categories || []), ...Object.keys(counts)].filter((c, i, a) => counts[c] && a.indexOf(c) === i);
  $('#cats').innerHTML = order.map(c => `<button class="cat" type="button" data-cat="${esc(c)}"><span class="ci">${icon(c)}</span><b>${esc(c)}</b><small>${counts[c]} item${counts[c] === 1 ? '' : 's'}</small></button>`).join('');
  $('#categories').hidden = !order.length;
}

function renderChips() {
  const used = new Set(DATA.products.map(p => p.category));
  const cats = ['All', ...(DATA.shop.categories || []).filter(c => used.has(c)), ...[...used].filter(c => !(DATA.shop.categories || []).includes(c))];
  $('#chips').innerHTML = cats.map(c => `<button class="chip ${c === cat ? 'on' : ''}" data-c="${esc(c)}">${c === 'All' ? '' : icon(c) + ' '}${esc(c)}</button>`).join('');
}

function stockHtml(p) {
  return !(p.stock > 0) ? '<span class="stock out">Out of stock</span>'
    : p.stock <= 3 ? `<span class="stock low">Only ${esc(p.stock)} left</span>` : '<span class="stock in">In stock</span>';
}

function renderGrid() {
  let list = DATA.products.filter(p =>
    (cat === 'All' || p.category === cat) &&
    (!query || (p.name + ' ' + p.category + ' ' + (p.description || '') + ' ' + (p.details || '')).toLowerCase().includes(query)));
  // "default" keeps the exact order set in the admin panel
  if (sort === 'low') list.sort((a, b) => a.price - b.price);
  else if (sort === 'high') list.sort((a, b) => b.price - a.price);
  else if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
  else if (sort === 'featured') list.sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0));

  const info = $('#resultInfo');
  if (query) { info.hidden = false; info.innerHTML = `${list.length} result${list.length === 1 ? '' : 's'} for “${esc(query)}” <button type="button" id="clearSearch">Clear</button>`; }
  else info.hidden = true;

  if (!list.length) { $('#grid').innerHTML = '<div class="empty">No products found.</div>'; return; }
  $('#grid').innerHTML = list.map(p => {
    const out = !(p.stock > 0);
    const sale = p.oldPrice > p.price ? `<span class="sale">-${Math.round((1 - p.price / p.oldPrice) * 100)}%</span>` : '';
    const n = gallery(p).length;
    return `<article class="card" data-card="${esc(p.id)}">
      <div class="img ${p.image ? '' : 'ph'}">${thumb(p)}
        <span class="tag ${p.condition === 'Used' ? 'used' : 'new'}">${esc(p.condition || 'New')}</span>${sale}${n > 1 ? `<span class="cnt">📷 ${n}</span>` : ''}</div>
      <div class="info"><small>${esc(p.category)}</small>
        <h3><a class="open" href="#p-${encodeURIComponent(p.id)}" data-open="${esc(p.id)}">${esc(p.name)}</a></h3>
        <p>${esc(p.description)}</p>
        ${stockHtml(p)}
        <div class="row"><span class="price">${money(p.price)}${p.oldPrice > p.price ? `<s>${money(p.oldPrice)}</s>` : ''}</span>
        <button class="add" data-id="${esc(p.id)}" ${out ? 'disabled' : ''}>${out ? 'Sold out' : 'Add'}</button></div>
      </div></article>`;
  }).join('');
}

/* ---------- cart ---------- */
function saveCart() { try { localStorage.setItem('cart', JSON.stringify(cart)); } catch (e) {} }

function renderCart() {
  const entries = Object.entries(cart).map(([id, n]) => ({ p: DATA.products.find(x => x.id === id), n })).filter(e => e.p);
  const count = entries.reduce((a, e) => a + e.n, 0);
  const total = entries.reduce((a, e) => a + e.n * e.p.price, 0);
  $('#cartCount').textContent = count;
  $('#total').textContent = money(total);
  $('#items').innerHTML = entries.length ? entries.map(({ p, n }) => `
    <div class="ci"><div class="t">${thumb(p)}</div>
      <div class="m"><div>${esc(p.name)}</div><div style="color:var(--muted)">${money(p.price)}</div></div>
      <div class="qty"><button data-d="-1" data-id="${esc(p.id)}">−</button><span>${n}</span><button data-d="1" data-id="${esc(p.id)}">+</button></div>
    </div>`).join('') : '<div class="empty">Your cart is empty.</div>';

  const wa = $('#wa');
  if (!entries.length) { wa.classList.add('dis'); wa.removeAttribute('href'); return; }
  const lines = entries.map(({ p, n }) => `• ${n} x ${p.name} (${money(p.price * n)})`);
  const msg = `Hi! I'd like to order:\n${lines.join('\n')}\n\nTotal: ${money(total)}`;
  wa.classList.remove('dis');
  wa.href = waLink(msg) || '#';
}

function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 1600); }
function drawer(on) { $('#drawer').classList.toggle('on', on); $('#ov').classList.toggle('on', on); }

function addToCart(id) {
  const p = DATA.products.find(x => x.id === id); if (!p) return;
  if ((cart[p.id] || 0) >= p.stock) return toast('Max stock reached');
  cart[p.id] = (cart[p.id] || 0) + 1; saveCart(); renderCart(); toast('Added to cart');
}

/* ---------- navbar: search + mobile menu ---------- */
function setSearch(open) {
  $('#searchpanel').hidden = !open; $('#openSearch').setAttribute('aria-expanded', String(open));
  if (open) { $('#mnav').hidden = true; $('#q').focus(); }
}
$('#openSearch').onclick = () => setSearch($('#searchpanel').hidden);
$('#qclose').onclick = () => { $('#q').value = ''; query = ''; renderGrid(); setSearch(false); };
$('#q').addEventListener('input', e => {
  const had = query; query = e.target.value.trim().toLowerCase();
  if (query && cat !== 'All') { cat = 'All'; renderChips(); }
  renderGrid();
  if (query && !had) $('#shop').scrollIntoView({ behavior: 'smooth' });
});
$('#burger').onclick = () => { const open = $('#mnav').hidden; $('#mnav').hidden = !open; $('#burger').setAttribute('aria-expanded', String(open)); if (open) setSearch(false); };
$('#mnav').addEventListener('click', e => { if (e.target.closest('a')) { $('#mnav').hidden = true; $('#burger').setAttribute('aria-expanded', 'false'); } });

/* ---------- product expander ---------- */
let cur = null, lastFocus = null;

function openProduct(id, push = true) {
  const p = DATA.products.find(x => x.id === id); if (!p) return;
  cur = { p, imgs: gallery(p), i: 0 };
  if ($('#mwrap').hidden) lastFocus = document.activeElement;
  buildModal();
  $('#mwrap').hidden = false; document.body.style.overflow = 'hidden';
  $('#modal').scrollTop = 0; $('#modal').focus();
  if (push) { try { history.replaceState(null, '', '#p-' + encodeURIComponent(id)); } catch (e) {} }
}

function closeProduct() {
  if ($('#mwrap').hidden) return;
  $('#mwrap').hidden = true; document.body.style.overflow = ''; cur = null;
  try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
  if (lastFocus && lastFocus.focus) lastFocus.focus();
}

function buildModal() {
  const { p, imgs } = cur, out = !(p.stock > 0);
  $('#mTitle').textContent = p.name;
  $('#mCat').textContent = p.category;
  $('#mMeta').innerHTML = `<span class="tag static ${p.condition === 'Used' ? 'used' : 'new'}">${esc(p.condition || 'New')}</span> ${stockHtml(p)}`;
  $('#mPrice').innerHTML = `${money(p.price)}${p.oldPrice > p.price ? ` <s>${money(p.oldPrice)}</s> <span class="pct">-${Math.round((1 - p.price / p.oldPrice) * 100)}%</span>` : ''}`;
  $('#mLead').textContent = p.description || '';
  $('#mDesc').textContent = p.details || '';
  $('#mDesc').hidden = !p.details;
  const add = $('#mAdd'); add.dataset.id = p.id; add.disabled = out; add.textContent = out ? 'Sold out' : 'Add to cart';
  const link = location.origin + location.pathname + '#p-' + encodeURIComponent(p.id);
  const wl = waLink(`Hi! I'm interested in: ${p.name} (${money(p.price)})\n${link}`);
  $('#mWa').hidden = !wl; if (wl) $('#mWa').href = wl;

  $('#mstage').innerHTML = imgs.length
    ? `<img id="mimg" alt="">` + (imgs.length > 1
        ? `<button class="nav-b prev" type="button" data-nav="-1" aria-label="Previous photo">‹</button><button class="nav-b next" type="button" data-nav="1" aria-label="Next photo">›</button><span class="mcount" id="mcount"></span>` : '')
    : `<div class="phbig">${icon(p.category)}</div>`;
  $('#mthumbs').innerHTML = imgs.length > 1
    ? imgs.map((s, k) => `<button type="button" data-th="${k}" aria-label="Show photo ${k + 1}"><img src="${esc(s)}" alt="" loading="lazy"></button>`).join('') : '';
  updateStage();
}

function updateStage() {
  const { p, imgs, i } = cur; if (!imgs.length) return;
  const im = $('#mimg'); im.src = imgs[i]; im.alt = `${p.name}, photo ${i + 1} of ${imgs.length}`;
  const c = $('#mcount'); if (c) c.textContent = `${i + 1} / ${imgs.length}`;
  document.querySelectorAll('#mthumbs button').forEach((b, k) => { b.classList.toggle('on', k === i); if (k === i) b.scrollIntoView({ block: 'nearest', inline: 'center' }); });
  if (imgs.length > 1) { const n = new Image(); n.src = imgs[(i + 1) % imgs.length]; }
}

function go(d) { if (!cur || cur.imgs.length < 2) return; cur.i = (cur.i + d + cur.imgs.length) % cur.imgs.length; updateStage(); }

function routeHash() {
  const m = location.hash.match(/^#p-(.+)$/);
  if (m) { try { openProduct(decodeURIComponent(m[1]), false); } catch (e) {} } else closeProduct();
}

/* ---------- events ---------- */
document.addEventListener('click', e => {
  if (e.target.closest('#mclose') || e.target.id === 'mback') return closeProduct();
  const nav = e.target.closest('[data-nav]'); if (nav) return go(+nav.dataset.nav);
  const th = e.target.closest('[data-th]'); if (th) { cur.i = +th.dataset.th; return updateStage(); }

  const add = e.target.closest('.add'); if (add) return addToCart(add.dataset.id);

  if (e.target.closest('#clearSearch')) { $('#q').value = ''; query = ''; renderGrid(); return; }

  const tile = e.target.closest('.cat[data-cat]');
  if (tile) { cat = tile.dataset.cat; query = ''; $('#q').value = ''; renderChips(); renderGrid(); $('#shop').scrollIntoView({ behavior: 'smooth' }); return; }

  const chip = e.target.closest('.chip'); if (chip) { cat = chip.dataset.c; renderChips(); renderGrid(); return; }

  const q = e.target.closest('.qty button'); if (q) {
    const id = q.dataset.id, p = DATA.products.find(x => x.id === id), d = +q.dataset.d;
    const n = (cart[id] || 0) + d;
    if (n <= 0) delete cart[id]; else if (n <= p.stock) cart[id] = n; else toast('Max stock reached');
    saveCart(); renderCart(); return;
  }

  const card = e.target.closest('[data-card]');
  if (card) { e.preventDefault(); openProduct(card.dataset.card); }
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('#mwrap').hidden && !$('#searchpanel').hidden) return setSearch(false);
  if ($('#mwrap').hidden) return;
  if (e.key === 'Escape') return closeProduct();
  if (e.key === 'ArrowLeft') return go(-1);
  if (e.key === 'ArrowRight') return go(1);
  if (e.key === 'Tab') {
    const f = [...$('#modal').querySelectorAll('button:not([disabled]),a[href]')].filter(el => el.offsetParent !== null);
    if (!f.length) return;
    const a = document.activeElement, first = f[0], last = f[f.length - 1];
    if (e.shiftKey && (a === first || a === $('#modal'))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
  }
});

let sx = null;
$('#mstage').addEventListener('touchstart', e => { sx = e.touches[0].clientX; }, { passive: true });
$('#mstage').addEventListener('touchend', e => {
  if (sx === null) return; const dx = e.changedTouches[0].clientX - sx; sx = null;
  if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
});
window.addEventListener('hashchange', routeHash);

$('#sort').addEventListener('change', e => { sort = e.target.value; renderGrid(); });
$('#openCart').onclick = () => drawer(true);
$('#closeCart').onclick = $('#ov').onclick = () => drawer(false);
$('#clear').onclick = () => { cart = {}; saveCart(); renderCart(); };

load();
