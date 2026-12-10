/* admin.js: staff login + product editor.
 * The GitHub token only ever exists decrypted in this tab's memory after a valid
 * login. Nothing secret is written to localStorage / sessionStorage / cookies. */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const IDLE_MS = 15 * 60 * 1000, MAX_IMAGES = 7;
  const LOCK_NOTE = 'Authorised staff only. There is no sign-up: accounts are created by the shop owner.';

  // Remove anything older versions of this page left in the browser (plaintext token!).
  ['gOwner', 'gRepo', 'gBranch', 'gToken'].forEach(k => { try { localStorage.removeItem(k); } catch (e) {} });

  let vault = null, session = null;            // session = { user, token, owner, repo, branch }, memory only
  let data = { shop: { categories: [] }, products: [] };
  let sha = null, loaded = false, dirty = false, editing = null, formImages = [];
  const pending = {};                           // image path -> { b64, dataUrl } waiting to be uploaded
  let lastActive = Date.now();

  const rand = () => [...crypto.getRandomValues(new Uint8Array(4))].map(b => b.toString(16).padStart(2, '0')).join('');
  function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 2400); }
  function setStatus(t, warn) { const s = $('#status'); s.textContent = t; s.classList.toggle('dirty', !!warn); }
  function markDirty() { dirty = true; setStatus('Unpublished changes. Press "Publish to GitHub" to make them live.', true); $('#publish').disabled = false; }

  /* ---------- login ---------- */
  let fails = 0, blockedUntil = 0;
  try { const o = JSON.parse(localStorage.getItem('lf') || '{}'); fails = o.n || 0; blockedUntil = o.until || 0; } catch (e) {}
  const saveFails = () => { try { localStorage.setItem('lf', JSON.stringify({ n: fails, until: blockedUntil })); } catch (e) {} };
  const lockErr = t => { $('#lErr').textContent = t || ''; };
  const busy = on => { $('#lBtn').disabled = on; $('#lBtn').textContent = on ? 'Checking...' : 'Log in'; };

  async function loadVault() {
    try {
      const r = await fetch('auth.json', { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      vault = await r.json();
    } catch (e) {
      $('#lBtn').disabled = true; $('#lUser').disabled = true; $('#lPass').disabled = true;
      lockErr('Setup required: auth.json was not found. Create it with vault-tool.html and upload it to the repo.');
    }
  }

  async function onLogin(e) {
    e.preventDefault();
    const wait = blockedUntil - Date.now();
    if (wait > 0) return lockErr(`Too many attempts. Try again in ${Math.ceil(wait / 1000)}s.`);
    const user = $('#lUser').value.trim(), pass = $('#lPass').value;
    if (!user || !pass) return lockErr('Enter your username and password.');
    busy(true); lockErr('');
    let res = null;
    try { res = await Vault.unlock(vault, user, pass); }
    catch (err) { busy(false); return lockErr('Login failed: ' + ((err && err.message) || err)); }
    $('#lPass').value = '';
    if (!res) {
      fails++; blockedUntil = Date.now() + Math.min(60000, 1000 * 2 ** Math.min(fails - 1, 6)); saveFails();
      busy(false); return lockErr('Incorrect username or password.');
    }
    fails = 0; blockedUntil = 0; saveFails();
    const s = res.secret; res.dek.fill(0);
    session = { user: user.toLowerCase(), token: s.t, owner: s.o, repo: s.r, branch: s.b || 'main' };
    lastActive = Date.now(); busy(false);
    showApp();
    if (!loaded || !dirty) await loadFromGitHub();
    else { setStatus('Session resumed. You still have unpublished changes.', true); $('#publish').disabled = false; }
  }

  function showApp() {
    $('#lock').hidden = true; $('#app').hidden = false;
    $('#who').textContent = 'Signed in as ' + session.user; $('#who').hidden = false; $('#logout').hidden = false;
    document.title = 'Admin | Shop';
  }
  function lock(note) {
    session = null;                              // drops the token from memory
    $('#app').hidden = true; $('#lock').hidden = false; $('#who').hidden = true; $('#logout').hidden = true;
    $('#lPass').value = ''; lockErr(''); $('#lockNote').textContent = note || LOCK_NOTE; document.title = 'Staff Login | Shop';
    $('#lUser').focus();
  }
  function logout() {
    if (dirty && !confirm('You have unpublished changes. Log out and discard them?')) return;
    data = { shop: { categories: [] }, products: [] }; sha = null; loaded = false; dirty = false; editing = null;
    Object.keys(pending).forEach(k => delete pending[k]); resetForm(); lock();
  }
  setInterval(() => {
    if (session && Date.now() - lastActive > IDLE_MS)
      lock(dirty ? 'Locked after 15 minutes of inactivity. Your unpublished changes are kept: log in again to continue.' : 'Logged out after 15 minutes of inactivity.');
  }, 15000);
  ['pointerdown', 'keydown', 'scroll'].forEach(ev => addEventListener(ev, () => { lastActive = Date.now(); }, { passive: true }));

  /* ---------- GitHub ---------- */
  async function gh(path, opts = {}) {
    const res = await fetch('https://api.github.com' + path, Object.assign({}, opts, {
      headers: { Authorization: 'Bearer ' + session.token, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' }
    }));
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { const err = new Error(j.message || res.status); err.status = res.status; throw err; }
    return j;
  }
  const contents = p => `/repos/${session.owner}/${session.repo}/contents/${p}`;
  const b64enc = s => { const b = new TextEncoder().encode(s); let bin = ''; b.forEach(c => bin += String.fromCharCode(c)); return btoa(bin); };
  const b64dec = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, '')), c => c.charCodeAt(0)));

  async function loadFromGitHub() {
    setStatus('Loading products from GitHub...'); $('#publish').disabled = true;
    try {
      const j = await gh(`${contents('products.json')}?ref=${encodeURIComponent(session.branch)}&t=${Date.now()}`);
      data = JSON.parse(b64dec(j.content)); sha = j.sha; dirty = false; loaded = true;
      normalize(); renderAll();
      setStatus(`Connected to ${session.owner}/${session.repo} (${session.branch}). Nothing unpublished.`);
    } catch (e) {
      if (e.status === 404) {
        try {
          await gh(`/repos/${session.owner}/${session.repo}`);
          sha = null; loaded = true; normalize(); renderAll(); markDirty();
          toast('No products.json in the repo yet. It will be created on publish.');
        } catch (e2) { setStatus('Could not reach the repo: ' + e2.message + '. Ask the owner to check the token.', true); }
      } else setStatus('Could not load: ' + e.message, true);
    }
  }

  async function publish() {
    if (!session) return;
    $('#publish').disabled = true; setStatus('Publishing...');
    try {
      const used = new Set();
      data.products.forEach(p => { if (p.image) used.add(p.image); (p.images || []).forEach(i => used.add(i)); });
      if (data.shop.logo) used.add(data.shop.logo);
      if (data.shop.favicon) used.add(data.shop.favicon);
      for (const [path, img] of Object.entries(pending)) {
        if (!used.has(path)) { delete pending[path]; continue; }
        let s; try { s = (await gh(`${contents(path)}?ref=${encodeURIComponent(session.branch)}&t=${Date.now()}`)).sha; } catch (e) {}
        await gh(contents(path), { method: 'PUT', body: JSON.stringify({ message: `Add image ${path} (by ${session.user})`, content: img.b64, branch: session.branch, sha: s }) });
        delete pending[path];
      }
      const body = { message: `Update shop (by ${session.user})`, content: b64enc(JSON.stringify(data, null, 2) + '\n'), branch: session.branch };
      if (sha) body.sha = sha;
      const j = await gh(contents('products.json'), { method: 'PUT', body: JSON.stringify(body) });
      sha = j.content.sha; dirty = false;
      setStatus('Published. The live site updates in about a minute.'); toast('Published ✔');
    } catch (e) {
      $('#publish').disabled = false;
      setStatus('Publish failed: ' + e.message + (e.status === 409 || /does not match/i.test(e.message) ? ' (someone else changed the shop: use "Reload from GitHub" and redo your change)' : ''), true);
    }
  }

  /* ---------- rendering ---------- */
  function normalize() { data.shop = data.shop || {}; data.shop.categories = data.shop.categories || []; data.products = data.products || []; }
  const srcFor = s => (pending[s] && pending[s].dataUrl) || s;
  const mtOn = () => !!(data.shop.maintenance && data.shop.maintenance.enabled);

  function previewBox(sel, path, empty) {
    const el = $(sel); el.textContent = '';
    if (!path) { el.textContent = empty; return; }
    const im = new Image(); im.src = srcFor(path); im.alt = ''; el.appendChild(im);
  }

  function renderAll() {
    const cats = [...new Set([...(data.shop.categories || []), ...data.products.map(p => p.category)])];
    const cur = $('#fCat').value;
    $('#fCat').innerHTML = cats.map(c => `<option>${esc(c)}</option>`).join('') || '<option>General</option>';
    if (cats.includes(cur)) $('#fCat').value = cur;
    const s = data.shop;
    $('#sName').value = s.name || ''; $('#sWa').value = s.whatsapp || ''; $('#sCur').value = s.currency || 'Rs';
    $('#sMail').value = s.email || ''; $('#sTag').value = s.tagline || ''; $('#sCats').value = (s.categories || []).join(', ');
    $('#sCity').value = s.city || ''; $('#sHours').value = s.hours || ''; $('#sAbout').value = s.about || ''; $('#sHideName').checked = !!s.hideName;
    previewBox('#logoPrev', s.logo, 'No logo yet'); previewBox('#favPrev', s.favicon, 'No favicon yet');
    // maintenance
    const on = mtOn();
    $('#mtState').textContent = on ? 'ON' : 'OFF'; $('#mtState').classList.toggle('on', on);
    $('#mtBanner').hidden = !on;
    $('#mtToggle').textContent = on ? 'Turn OFF maintenance mode and reopen the shop' : 'Turn ON maintenance mode';
    $('#mtMsg').value = (s.maintenance && s.maintenance.message) || '';
    // products
    $('#count').textContent = `(${data.products.length})`;
    $('#rows').innerHTML = data.products.map((p, i) => {
      const src = p.image ? srcFor(p.image) : '';
      const n = (p.image ? 1 : 0) + (p.images || []).length, last = i === data.products.length - 1;
      return `<tr draggable="true" data-id="${esc(p.id)}"><td class="handle" title="Drag to reorder">⠿</td>
        <td><div class="thumb">${src ? `<img src="${esc(src)}" alt="">` : '📦'}</div></td>
        <td>${esc(p.name)}<div style="color:var(--muted);font-size:.75rem">${esc(p.condition || '')}${p.featured ? ' · ⭐ featured' : ''} · ${n} photo${n === 1 ? '' : 's'}</div></td>
        <td class="hm">${esc(p.category)}</td><td>${Number(p.price).toLocaleString('en-US')}</td><td>${esc(p.stock)}</td>
        <td><div class="acts">
          <button class="btn ghost sm" type="button" data-mv="up" data-id="${esc(p.id)}" title="Move up" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button class="btn ghost sm" type="button" data-mv="down" data-id="${esc(p.id)}" title="Move down" ${last ? 'disabled' : ''}>↓</button>
          <button class="btn ghost sm" type="button" data-mv="top" data-id="${esc(p.id)}" title="Move to top" ${i === 0 ? 'disabled' : ''}>⤒</button>
          <button class="btn ghost sm" type="button" data-e="${esc(p.id)}">Edit</button><button class="btn danger sm" type="button" data-x="${esc(p.id)}">Delete</button></div></td></tr>`;
    }).join('') || '<tr><td colspan="7" style="color:var(--muted);padding:20px">No products yet.</td></tr>';
  }

  function renderGal() {
    $('#gal').innerHTML = formImages.map((src, i) => `<div class="g ${i === 0 ? 'cover' : ''}">
      <img src="${esc(srcFor(src))}" alt=""><span class="gt">${i === 0 ? 'Cover' : '#' + (i + 1)}</span>
      <div class="gb"><button type="button" data-m="-1" data-i="${i}" ${i === 0 ? 'disabled' : ''} title="Move earlier">←</button><button type="button" data-m="1" data-i="${i}" ${i === formImages.length - 1 ? 'disabled' : ''} title="Move later">→</button><button type="button" data-r="${i}" title="Remove">✕</button></div></div>`
    ).join('') || '<div class="hint">No photos yet.</div>';
  }

  function resetForm() {
    editing = null; formImages = [];
    ['fName', 'fPrice', 'fOld', 'fDesc', 'fDetails', 'fImgUrl'].forEach(i => $('#' + i).value = '');
    $('#fStock').value = 1; $('#fFeat').value = '0'; $('#fCond').value = 'New';
    $('#formTitle').textContent = 'Add product'; $('#save').textContent = 'Add product'; $('#cancel').hidden = true; renderGal();
  }

  /* ---------- images ---------- */
  async function decodeImage(file) {
    if (window.createImageBitmap) { try { return await createImageBitmap(file); } catch (e) {} }
    // fallback: data: URLs are allowed by our Content-Security-Policy, blob: URLs are not
    const dataUrl = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(file); });
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = dataUrl; });
    return img;
  }
  async function resizeImage(file) {
    const img = await decodeImage(file);
    const max = 1200, k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    if (img.close) img.close();
    const dataUrl = c.toDataURL('image/jpeg', 0.82);
    return { dataUrl, b64: dataUrl.split(',')[1] };
  }
  /** Brand images keep transparency (PNG). mode "logo": height <= 160. mode "fav": 64x64 square. */
  async function brandPng(file, mode) {
    const img = await decodeImage(file);
    const c = document.createElement('canvas'), ctx = c.getContext('2d');
    if (mode === 'fav') {
      c.width = c.height = 64;
      const k = Math.min(64 / img.width, 64 / img.height), w = img.width * k, h = img.height * k;
      ctx.drawImage(img, (64 - w) / 2, (64 - h) / 2, w, h);
    } else {
      const k = Math.min(1, 160 / img.height, 640 / img.width);
      c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
      ctx.drawImage(img, 0, 0, c.width, c.height);
    }
    if (img.close) img.close();
    const dataUrl = c.toDataURL('image/png');
    return { dataUrl, b64: dataUrl.split(',')[1] };
  }
  async function setBrand(file, key, mode) {
    if (!file) return;
    if (!/^image\//.test(file.type)) return toast('That is not an image');
    try {
      const r = await brandPng(file, mode);
      const path = `images/${key}-${Date.now().toString(36)}-${rand()}.png`;
      pending[path] = r; data.shop[key] = path; renderAll(); markDirty(); toast(`${key === 'logo' ? 'Logo' : 'Favicon'} set (publish to make it live)`);
    } catch (e) { toast('Could not read that image (try PNG or JPG)'); }
  }

  /* ---------- events ---------- */
  $('#loginForm').addEventListener('submit', onLogin);
  $('#logout').onclick = logout;
  $('#publish').onclick = publish;
  $('#reload').onclick = () => { if (dirty && !confirm('Discard your unpublished changes and reload from GitHub?')) return; Object.keys(pending).forEach(k => delete pending[k]); resetForm(); loadFromGitHub(); };

  $('#pickFiles').onclick = () => $('#fFiles').click();
  $('#fFiles').onchange = async e => {
    const files = [...e.target.files]; e.target.value = '';
    for (const f of files) {
      if (formImages.length >= MAX_IMAGES) { toast(`Maximum ${MAX_IMAGES} photos per product`); break; }
      if (!/^image\//.test(f.type)) { toast(f.name + ' is not an image'); continue; }
      try { const r = await resizeImage(f); const path = `images/${Date.now().toString(36)}-${rand()}.jpg`; pending[path] = r; formImages.push(path); }
      catch (err) { toast('Could not read ' + f.name + ' (try JPG or PNG)'); }
    }
    renderGal();
  };
  $('#addUrl').onclick = () => {
    const u = $('#fImgUrl').value.trim(); if (!u) return;
    if (!/^(https:\/\/|images\/)[^\s"'<>]+$/i.test(u) || u.includes('..')) return toast('Use an https:// link');
    if (formImages.length >= MAX_IMAGES) return toast(`Maximum ${MAX_IMAGES} photos per product`);
    formImages.push(u); $('#fImgUrl').value = ''; renderGal();
  };
  $('#gal').onclick = e => {
    const mv = e.target.closest('[data-m]'), rm = e.target.closest('[data-r]');
    if (mv) { const i = +mv.dataset.i, j = i + +mv.dataset.m; if (j >= 0 && j < formImages.length) { [formImages[i], formImages[j]] = [formImages[j], formImages[i]]; renderGal(); } }
    if (rm) { formImages.splice(+rm.dataset.r, 1); renderGal(); }
  };

  $('#save').onclick = () => {
    const name = $('#fName').value.trim(), priceRaw = $('#fPrice').value;
    if (!name || priceRaw === '' || !(+priceRaw >= 0)) return toast('Name and price are required');
    const p = {
      id: editing || 'p' + Date.now().toString(36) + rand(), name, category: $('#fCat').value, price: +priceRaw,
      oldPrice: +$('#fOld').value || 0, condition: $('#fCond').value, stock: Math.max(0, parseInt($('#fStock').value) || 0),
      image: formImages[0] || '', images: formImages.slice(1), featured: $('#fFeat').value === '1',
      description: $('#fDesc').value.trim(), details: $('#fDetails').value.trim()
    };
    if (editing) data.products[data.products.findIndex(x => x.id === editing)] = p; else data.products.unshift(p);
    toast(editing ? 'Product updated' : 'Product added'); resetForm(); renderAll(); markDirty();
  };
  $('#cancel').onclick = resetForm;

  function moveProduct(id, how) {
    const i = data.products.findIndex(p => p.id === id); if (i < 0) return;
    const j = how === 'top' ? 0 : how === 'up' ? i - 1 : i + 1;
    if (j < 0 || j >= data.products.length || j === i) return;
    const [p] = data.products.splice(i, 1); data.products.splice(j, 0, p);
    renderAll(); markDirty();
  }

  $('#rows').onclick = e => {
    const mv = e.target.closest('[data-mv]'); if (mv) return moveProduct(mv.dataset.id, mv.dataset.mv);
    const ed = e.target.closest('[data-e]'), del = e.target.closest('[data-x]');
    if (ed) {
      const p = data.products.find(x => x.id === ed.dataset.e); if (!p) return; editing = p.id;
      $('#fName').value = p.name; $('#fCat').value = p.category; $('#fCond').value = p.condition || 'New';
      $('#fPrice').value = p.price; $('#fOld').value = p.oldPrice || ''; $('#fStock').value = p.stock;
      $('#fFeat').value = p.featured ? '1' : '0'; $('#fDesc').value = p.description || ''; $('#fDetails').value = p.details || '';
      formImages = [p.image, ...(p.images || [])].filter(Boolean); renderGal();
      $('#formTitle').textContent = 'Edit product'; $('#save').textContent = 'Save changes'; $('#cancel').hidden = false;
      window.scrollTo({ top: $('#formTitle').offsetTop - 90, behavior: 'smooth' });
    }
    if (del) {
      const p = data.products.find(x => x.id === del.dataset.x); if (!p) return;
      if (confirm(`Delete "${p.name}"?`)) { data.products = data.products.filter(x => x.id !== p.id); if (editing === p.id) resetForm(); renderAll(); markDirty(); }
    }
  };

  // drag and drop reordering
  let dragId = null;
  const clearOver = () => document.querySelectorAll('#rows tr.over,#rows tr.dragging').forEach(x => x.classList.remove('over', 'dragging'));
  $('#rows').addEventListener('dragstart', e => {
    const tr = e.target.closest('tr[data-id]'); if (!tr) return;
    dragId = tr.dataset.id; tr.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId);
  });
  $('#rows').addEventListener('dragover', e => {
    if (!dragId) return; e.preventDefault();
    const tr = e.target.closest('tr[data-id]');
    document.querySelectorAll('#rows tr.over').forEach(x => x.classList.remove('over'));
    if (tr && tr.dataset.id !== dragId) tr.classList.add('over');
  });
  $('#rows').addEventListener('drop', e => {
    e.preventDefault();
    const tr = e.target.closest('tr[data-id]'), from = data.products.findIndex(p => p.id === dragId);
    const to = tr ? data.products.findIndex(p => p.id === tr.dataset.id) : -1;
    dragId = null; clearOver();
    if (from < 0 || to < 0 || from === to) return;
    const [p] = data.products.splice(from, 1); data.products.splice(to, 0, p);
    renderAll(); markDirty();
  });
  $('#rows').addEventListener('dragend', () => { dragId = null; clearOver(); });

  // brand images
  $('#pickLogo').onclick = () => $('#fLogo').click();
  $('#pickFav').onclick = () => $('#fFav').click();
  $('#fLogo').onchange = e => { const f = e.target.files[0]; e.target.value = ''; setBrand(f, 'logo', 'logo'); };
  $('#fFav').onchange = e => { const f = e.target.files[0]; e.target.value = ''; setBrand(f, 'favicon', 'fav'); };
  $('#rmLogo').onclick = () => { if (data.shop.logo) { delete data.shop.logo; renderAll(); markDirty(); } };
  $('#rmFav').onclick = () => { if (data.shop.favicon) { delete data.shop.favicon; renderAll(); markDirty(); } };

  $('#saveSettings').onclick = () => {
    Object.assign(data.shop, {
      name: $('#sName').value.trim(), whatsapp: $('#sWa').value.replace(/\D/g, ''), email: $('#sMail').value.trim(), currency: $('#sCur').value.trim() || 'Rs',
      city: $('#sCity').value.trim(), hours: $('#sHours').value.trim(), about: $('#sAbout').value.trim(), hideName: $('#sHideName').checked,
      tagline: $('#sTag').value.trim(), categories: $('#sCats').value.split(',').map(s => s.trim()).filter(Boolean)
    });
    renderAll(); markDirty(); toast('Settings applied (not published yet)');
  };

  // maintenance mode
  $('#mtMsg').addEventListener('input', () => {
    data.shop.maintenance = Object.assign({ enabled: false }, data.shop.maintenance, { message: $('#mtMsg').value.trim() }); markDirty();
  });
  $('#mtToggle').onclick = async () => {
    const on = !mtOn();
    const q = on
      ? 'Turn ON maintenance mode? Visitors will see only the "back soon" page as soon as this publishes. This also publishes any other unpublished changes.'
      : 'Turn OFF maintenance mode and reopen the shop? This also publishes any other unpublished changes.';
    if (!confirm(q)) return;
    data.shop.maintenance = { enabled: on, message: $('#mtMsg').value.trim() };
    renderAll(); markDirty(); await publish();
  };

  $('#dl').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' }));
    a.download = 'products.json'; document.body.appendChild(a); a.click(); a.remove();
  };
  addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  renderGal();
  if (!window.isSecureContext || !(window.crypto && crypto.subtle)) {
    $('#lBtn').disabled = true; $('#lUser').disabled = true; $('#lPass').disabled = true;
    lockErr('This page is not on a secure connection, so login cannot work. ' + (location.protocol === 'http:' ? 'Open https://' + location.host + location.pathname + ' instead, and turn on "Enforce HTTPS" in your repo under Settings → Pages.' : ''));
  } else loadVault();
})();
