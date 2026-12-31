// Secrets pasted on the admin and family pages: the site's AI keys (ids k_…), the email password (m_…), the mail
// sign-in's tokens and client secret (o_…) and families' own AI keys (f_…). They are kept in one file next to the
// database ($JCODE_DATA/secrets.json, mode 600), not in the database, so they are not in the daily backups.
// Settings refer to a secret by an opaque id; the browser only ever learns whether one is saved and its last 4
// characters. One Secrets object per process: every save rewrites the whole file.
//
// Encrypted at rest when the server has a key file (JCODE_SECRET_KEY_FILE, 32 random bytes in base64, made with
// `node scripts/admin.mjs secret-key`): each value is sealed with AES-256-GCM, so a copy of secrets.json alone gives
// nothing away. The key file lives outside the data directory. A plain file is encrypted the first time the server
// starts with a key. Without the key an encrypted file can't be read, and it is never overwritten.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export const REF = /^[kmof]_[a-f0-9]{16}$/;
export const DEFAULT_KEY_FILE = path.join(os.homedir(), '.config', 'jcode', 'secret.key');

/** Read a key file: 32 bytes as base64 (or hex). null if missing or not a key. */
export function readKeyFile(file) {
  if (!file) return null;
  let text;
  try {
    text = fs.readFileSync(file, 'utf8').trim();
  } catch {
    return null;
  }
  const buf = /^[0-9a-f]{64}$/i.test(text) ? Buffer.from(text, 'hex') : Buffer.from(text, 'base64');
  return buf.length === 32 ? buf : null;
}

/** Make a key file (mode 600) if there is none. Returns true if it was made. */
export function makeKeyFile(file = DEFAULT_KEY_FILE) {
  if (fs.existsSync(file)) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, `${crypto.randomBytes(32).toString('base64')}\n`, { mode: 0o600, flag: 'wx' });
  return true;
}

const seal = (key, value) => {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(String(value), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), ct].map((b) => b.toString('base64')).join('.');
};
const unseal = (key, sealed) => {
  const [iv, tag, ct] = String(sealed)
    .split('.')
    .map((s) => Buffer.from(s, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]).toString('utf8');
};

export class Secrets {
  /**
   * @param {string|null} dir data directory; null keeps keys in memory only (tests)
   * @param {object} [o]
   * @param {string|null} [o.keyFile] the key to encrypt with (default $JCODE_SECRET_KEY_FILE; none = a plain file)
   * @param {string|null} [o.fallbackKeyFile] a key to try when the file is encrypted and keyFile gives none (the admin tool)
   */
  // migrate: encrypt a plain file on start when there is a key (the server does; the read-only admin CLI doesn't, so it
  // never rewrites the file under a running server).
  constructor(dir, { keyFile = process.env.JCODE_SECRET_KEY_FILE || null, fallbackKeyFile = DEFAULT_KEY_FILE, migrate = true } = {}) {
    this.file = dir ? path.join(dir, 'secrets.json') : null;
    this.map = {};
    this.key = readKeyFile(keyFile);
    this.locked = false; // an encrypted file we have no key for: never overwrite it
    if (keyFile && !this.key) console.error(`jcode: no usable secret key at ${keyFile}; secrets stay unencrypted`);
    if (!this.file || !fs.existsSync(this.file)) return;
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {};
    } catch (e) {
      // unreadable (permissions) or damaged: never replace it with a file that has lost the saved secrets
      this.locked = true;
      console.error(`jcode: can't read ${this.file} (${e.code || 'not JSON'}); saved secrets are unavailable and won't be overwritten`);
      return;
    }
    if (raw.v === 2 && raw.data && typeof raw.data === 'object') {
      const key = this.key || readKeyFile(fallbackKeyFile);
      if (!key) {
        this.locked = true;
        console.error('jcode: secrets.json is encrypted and there is no key to read it');
        return;
      }
      let bad = 0;
      for (const [ref, sealed] of Object.entries(raw.data)) {
        try {
          this.map[ref] = unseal(key, sealed);
        } catch {
          bad++;
        }
      }
      if (bad) {
        // the wrong key (a new key file, or JCODE_SECRET_KEY_FILE pointing elsewhere): a save would drop those secrets
        this.locked = true;
        console.error(`jcode: ${bad} saved secret(s) don't open with this key; is it the right key file? Not saving until it is.`);
      }
      this.key = key; // a save keeps it encrypted
    } else {
      this.map = raw;
      if (migrate && this.key && Object.keys(this.map).length) this.save(); // encrypt a plain file the first time we have a key
    }
  }

  /** Is the file encrypted (or will it be, on the next save)? */
  get encrypted() {
    return !!this.key;
  }

  get(ref) {
    return REF.test(ref || '') ? this.map[ref] || '' : '';
  }

  /** Save a secret; returns its id. scope: 'k' site AI keys, 'm' the email password, 'o' the mail sign-in, 'f' a family's AI key. */
  add(value, scope = 'k') {
    const ref = `${scope}_${crypto.randomBytes(8).toString('hex')}`;
    this.map[ref] = String(value);
    this.save();
    return ref;
  }

  /** Forget every secret of one scope that the settings no longer use. */
  keepOnly(refs, scope = 'k') {
    const keep = new Set(refs.filter(Boolean));
    let changed = false;
    for (const ref of Object.keys(this.map)) {
      if (ref.startsWith(`${scope}_`) && !keep.has(ref)) {
        delete this.map[ref];
        changed = true;
      }
    }
    if (changed) this.save();
  }

  save() {
    if (!this.file) return;
    if (this.locked) throw Object.assign(new Error('secrets_locked'), { code: 'secrets_locked' });
    const body = this.key ? { v: 2, alg: 'aes-256-gcm', data: Object.fromEntries(Object.entries(this.map).map(([r, v]) => [r, seal(this.key, v)])) } : this.map;
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(body), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
    fs.chmodSync(this.file, 0o600);
  }
}

/** "sk-ant-api03-…abcd" → "…abcd" */
export const hint = (key) => (key && key.length >= 8 ? `…${key.slice(-4)}` : key ? '…' : '');
