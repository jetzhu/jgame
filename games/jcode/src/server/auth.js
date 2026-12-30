// Passwords and PINs (scrypt), random tokens (stored only as SHA-256 hashes), cookies, and in-memory rate limits.
import crypto from 'node:crypto';

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 };

export function hashSecret(secret) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(secret), salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

export function verifySecret(secret, stored) {
  if (!stored) {
    // same work as a real check, so a missing user is not faster to find
    crypto.scryptSync(String(secret), 'x', SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
    return false;
  }
  const [alg, N, r, p, salt, key] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const want = Buffer.from(key, 'base64url');
  const got = crypto.scryptSync(String(secret), Buffer.from(salt, 'base64url'), want.length, { N: Number(N), r: Number(r), p: Number(p) });
  return crypto.timingSafeEqual(want, got);
}

export const newToken = () => crypto.randomBytes(32).toString('base64url');
export const tokenHash = (t) => crypto.createHash('sha256').update(String(t)).digest('base64url');

export const validPassword = (pw) => typeof pw === 'string' && pw.length >= 8 && pw.length <= 200;
export const validPin = (pin) => typeof pin === 'string' && /^\d{4,6}$/.test(pin);
export const validUsername = (u) => typeof u === 'string' && /^[A-Za-z0-9_.-]{3,32}$/.test(u);

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

/** Set-Cookie value. HttpOnly + SameSite=Strict always; Secure behind HTTPS; Path = the app's base path. */
export function cookie(name, value, { maxAgeMs, path = '/', secure = false }) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${path}`, 'HttpOnly', 'SameSite=Strict'];
  if (maxAgeMs != null) parts.push(`Max-Age=${Math.max(0, Math.floor(maxAgeMs / 1000))}`);
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

/**
 * Failure counter with lockout: after `max` failures within `windowMs`, the key is locked for `lockMs`.
 * In memory (one process); a restart forgets, which is fine for a home server.
 */
export class Lockout {
  constructor({ max, windowMs, lockMs, now = Date.now }) {
    Object.assign(this, { max, windowMs, lockMs, now });
    this.map = new Map();
  }

  /** ms until unlocked, or 0. */
  locked(key) {
    const e = this.map.get(key);
    if (!e?.lockedUntil) return 0;
    const left = e.lockedUntil - this.now();
    if (left <= 0) {
      this.map.delete(key);
      return 0;
    }
    return left;
  }

  fail(key) {
    const t = this.now();
    let e = this.map.get(key);
    if (!e || t - e.start > this.windowMs) e = { start: t, n: 0 };
    e.n += 1;
    if (e.n >= this.max) e.lockedUntil = t + this.lockMs;
    this.map.set(key, e);
    if (this.map.size > 10000) this.map.delete(this.map.keys().next().value);
  }

  ok(key) {
    this.map.delete(key);
  }
}

/** Simple fixed-window request limiter per key. */
export class RateLimit {
  constructor({ max, windowMs, now = Date.now }) {
    Object.assign(this, { max, windowMs, now });
    this.map = new Map();
  }

  take(key) {
    const t = this.now();
    let e = this.map.get(key);
    if (!e || t - e.start > this.windowMs) e = { start: t, n: 0 };
    e.n += 1;
    this.map.set(key, e);
    if (this.map.size > 10000) this.map.delete(this.map.keys().next().value);
    return e.n <= this.max;
  }

  /** Would take() allow one more now? (Uses nothing up.) */
  has(key) {
    const e = this.map.get(key);
    return !e || this.now() - e.start > this.windowMs || e.n < this.max;
  }
}
