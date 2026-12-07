/* vault.js: encrypted credential vault.
 *
 * auth.json is public but contains only ciphertext. One random 256-bit data key
 * (DEK) encrypts the GitHub token. Each staff member has a "slot" holding the DEK
 * wrapped (AES-GCM) with a key derived from their username + password using
 * PBKDF2-SHA256. A wrong username or password simply fails to decrypt: nothing
 * is compared, and no password, hash or token is stored in readable form.
 * There is deliberately no sign-up: slots can only be created with the local
 * vault tool by someone who already holds the token or an existing login.
 */
(function (root) {
  'use strict';
  const enc = new TextEncoder(), dec = new TextDecoder();
  const ITER = 600000; // OWASP-recommended work factor for PBKDF2-HMAC-SHA256

  const b64 = {
    to(buf) {
      const u = new Uint8Array(buf); let s = '';
      for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
      return btoa(s);
    },
    from: str => Uint8Array.from(atob(str), c => c.charCodeAt(0))
  };
  const rnd = n => crypto.getRandomValues(new Uint8Array(n));
  const secretBytes = (user, pass) =>
    enc.encode(user.trim().toLowerCase().normalize('NFKC') + '\u0000' + pass.normalize('NFKC'));

  async function deriveKek(user, pass, salt, iter) {
    const base = await crypto.subtle.importKey('raw', secretBytes(user, pass), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  async function makeSlot(user, pass, dek, iter) {
    const salt = rnd(16), iv = rnd(12);
    const kek = await deriveKek(user, pass, salt, iter);
    const w = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, kek, dek);
    return { s: b64.to(salt), iv: b64.to(iv), w: b64.to(w) };
  }

  /** secret: any JSON-able object; users: [{user, pass}] */
  async function create(secret, users, iter = ITER) {
    const dek = rnd(32), iv = rnd(12);
    const key = await crypto.subtle.importKey('raw', dek, 'AES-GCM', false, ['encrypt']);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(secret)));
    const slots = [];
    for (const u of users) slots.push(await makeSlot(u.user, u.pass, dek, iter));
    dek.fill(0);
    return { v: 1, kdf: 'PBKDF2-SHA256', iter, slots, data: { iv: b64.to(iv), ct: b64.to(ct) } };
  }

  /** Returns { dek, secret } or null when the username/password is wrong. */
  async function unlock(vault, user, pass) {
    if (!vault || vault.v !== 1 || !Array.isArray(vault.slots) || !vault.data) throw new Error('Unsupported vault file');
    for (const sl of vault.slots) {
      try {
        const kek = await deriveKek(user, pass, b64.from(sl.s), vault.iter);
        const dek = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64.from(sl.iv) }, kek, b64.from(sl.w)));
        const key = await crypto.subtle.importKey('raw', dek, 'AES-GCM', false, ['decrypt']);
        const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64.from(vault.data.iv) }, key, b64.from(vault.data.ct));
        return { dek, secret: JSON.parse(dec.decode(pt)) };
      } catch (e) { /* not this slot */ }
    }
    return null;
  }

  async function addUser(vault, unlocked, user, pass) {
    const slot = await makeSlot(user, pass, unlocked.dek, vault.iter);
    return Object.assign({}, vault, { slots: vault.slots.concat([slot]) });
  }

  const COMMON = ['password', 'passw0rd', 'qwerty', 'letmein', 'welcome', 'admin', 'iloveyou', '123456', '111111', 'abc123', 'shop', 'computer'];
  /** Returns an error string, or '' when the password is acceptable. */
  function checkPassword(p, user) {
    if (p.length < 14) return 'Password must be at least 14 characters.';
    const lower = p.toLowerCase();
    if (user && user.length > 2 && lower.includes(user.toLowerCase())) return 'Password must not contain the username.';
    if (COMMON.some(w => lower.includes(w))) return 'Password contains a very common word. Use a random one (press Generate).';
    if (new Set(p).size < 6) return 'Password is too repetitive.';
    const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(r => r.test(p)).length;
    if (p.length < 20 && classes < 3) return 'Use at least 3 kinds of characters (lower, upper, digits, symbols) or 20+ characters.';
    return '';
  }

  const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  function randomPassword(len = 20) {
    const limit = 256 - (256 % ALPHA.length); let out = '';
    while (out.length < len) for (const b of rnd(len * 2)) { if (b < limit && out.length < len) out += ALPHA[b % ALPHA.length]; }
    return out;
  }

  root.Vault = { create, unlock, addUser, checkPassword, randomPassword, ITER };
})(typeof window !== 'undefined' ? window : globalThis);
