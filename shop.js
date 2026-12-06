const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ICONS = {'GPUs':'🎮','CPUs':'🧠','Motherboards':'🔌','RAM':'💾','Storage':'💽','Cooling':'❄️','Cases & PSUs':'🖥️','Peripherals':'⌨️','Prebuilt PCs':'🖥️'};

let DATA = { shop: {}, products: [] };
let cat = 'All', query = '', sort = 'featured';
let cart = {};
try { cart = JSON.parse(localStorage.getItem('cart') || '{}'); } catch (e) {}

const money = n => (DATA.shop.currency || 'Rs') + ' ' + Number(n).toLocaleString('en-US');
const icon = c => ICONS[c] || '📦';
const thumb = p => p.image ? `<img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy">` : icon(p.category);

async function load() {
  try {
    const r = await fetch('products.json?v=' + Date.now());
    DATA = await r.json();
  } catch (e) { console.error(e); }
  const s = DATA.shop || {};
  $('#shopName').textContent = s.name || 'SHOP';
  $('#shopName2').textContent = s.name || 'Shop';
  $('#tagline').textContent = s.tagline || '';
  document.title = (s.name || 'Shop') + ' | PC Parts & Accessories';
  $('#yr').textContent = new Date().getFullYear();
  // drop cart items that no longer exist
  Object.keys(cart).forEach(id => { if (!DATA.products.find(p => p.id === id)) delete cart[id]; });
  renderChips(); renderGrid(); renderCart();
}

function renderChips() {
  const used = new Set(DATA.products.map(p => p.category));
  const cats = ['All', ...(DATA.shop.categories || []).filter(c => used.has(c)), ...[...used].filter(c => !(DATA.shop.categories || []).includes(c))];
  $('#chips').innerHTML = cats.map(c => `<button class="chip ${c === cat ? 'on' : ''}" data-c="${esc(c)}">${c === 'All' ? '' : icon(c) + ' '}${esc(c)}</button>`).join('');
}

function renderGrid() {
  let list = DATA.products.filter(p =>
    (cat === 'All' || p.category === cat) &&
    (!query || (p.name + ' ' + p.category + ' ' + (p.description || '')).toLowerCase().includes(query)));
  if (sort === 'low') list.sort((a, b) => a.price - b.price);
  else if (sort === 'high') list.sort((a, b) => b.price - a.price);
  else if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
  else list.sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0));

  if (!list.length) { $('#grid').innerHTML = '<div class="empty">No products found.</div>'; return; }
  $('#grid').innerHTML = list.map(p => {
    const out = !(p.stock > 0);
    const stock = out ? '<span class="stock out">Out of stock</span>' : p.stock <= 3 ? `<span class="stock low">Only ${p.stock} left</span>` : '<span class="stock in">In stock</span>';
    const sale = p.oldPrice > p.price ? `<span class="sale">-${Math.round((1 - p.price / p.oldPrice) * 100)}%</span>` : '';
    return `<article class="card">
      <div class="img ${p.image ? '' : 'ph'}">${thumb(p)}
        <span class="tag ${p.condition === 'Used' ? 'used' : 'new'}">${esc(p.condition || 'New')}</span>${sale}</div>
      <div class="info"><small>${esc(p.category)}</small><h3>${esc(p.name)}</h3><p>${esc(p.description)}</p>
        ${stock}
        <div class="row"><span class="price">${money(p.price)}${p.oldPrice > p.price ? `<s>${money(p.oldPrice)}</s>` : ''}</span>
        <button class="add" data-id="${esc(p.id)}" ${out ? 'disabled' : ''}>${out ? 'Sold out' : 'Add'}</button></div>
      </div></article>`;
  }).join('');
}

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
  wa.href = `https://wa.me/${String(DATA.shop.whatsapp || '').replace(/\D/g, '')}?text=${encodeURIComponent(msg)}`;
}

function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 1600); }
function drawer(on) { $('#drawer').classList.toggle('on', on); $('#ov').classList.toggle('on', on); }

document.addEventListener('click', e => {
  const chip = e.target.closest('.chip'); if (chip) { cat = chip.dataset.c; renderChips(); renderGrid(); return; }
  const add = e.target.closest('.add'); if (add) {
    const p = DATA.products.find(x => x.id === add.dataset.id);
    if ((cart[p.id] || 0) >= p.stock) return toast('Max stock reached');
    cart[p.id] = (cart[p.id] || 0) + 1; saveCart(); renderCart(); return toast('Added to cart');
  }
  const q = e.target.closest('.qty button'); if (q) {
    const id = q.dataset.id, p = DATA.products.find(x => x.id === id), d = +q.dataset.d;
    const n = (cart[id] || 0) + d;
    if (n <= 0) delete cart[id]; else if (n <= p.stock) cart[id] = n; else toast('Max stock reached');
    saveCart(); renderCart();
  }
});
$('#q').addEventListener('input', e => { query = e.target.value.trim().toLowerCase(); renderGrid(); });
$('#sort').addEventListener('change', e => { sort = e.target.value; renderGrid(); });
$('#openCart').onclick = () => drawer(true);
$('#closeCart').onclick = $('#ov').onclick = () => drawer(false);
$('#clear').onclick = () => { cart = {}; saveCart(); renderCart(); };

load();
