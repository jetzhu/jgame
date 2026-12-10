// API keys pasted on the admin page. They are kept in one file next to the database ($JCODE_DATA/secrets.json, mode
// 600), not in the database, so they are not in the daily backups. Settings refer to a key by an opaque id
// (key_ref); the browser only ever learns whether a key is saved and its last 4 characters.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const REF = /^k_[a-f0-9]{16}$/;

export class Secrets {
  /** @param {string|null} dir data directory; null keeps keys in memory only (tests) */
  constructor(dir) {
    this.file = dir ? path.join(dir, 'secrets.json') : null;
    this.map = {};
    if (this.file && fs.existsSync(this.file)) {
      try {
        this.map = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {};
      } catch {
        this.map = {};
      }
    }
  }

  get(ref) {
    return REF.test(ref || '') ? this.map[ref] || '' : '';
  }

  /** Save a key; returns its id. */
  add(value) {
    const ref = `k_${crypto.randomBytes(8).toString('hex')}`;
    this.map[ref] = String(value);
    this.save();
    return ref;
  }

  /** Forget every key the settings no longer use. */
  keepOnly(refs) {
    const keep = new Set(refs.filter(Boolean));
    let changed = false;
    for (const ref of Object.keys(this.map)) {
      if (!keep.has(ref)) {
        delete this.map[ref];
        changed = true;
      }
    }
    if (changed) this.save();
  }

  save() {
    if (!this.file) return;
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.map), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
    fs.chmodSync(this.file, 0o600);
  }
}

/** "sk-ant-api03-…abcd" → "…abcd" */
export const hint = (key) => (key && key.length >= 8 ? `…${key.slice(-4)}` : key ? '…' : '');
