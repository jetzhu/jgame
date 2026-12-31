// Secrets pasted on the admin pages: AI keys (ids k_…), the email password (m_…) and the mail sign-in's tokens and
// client secret (o_…). They are kept in one file next
// to the database ($JCODE_DATA/secrets.json, mode 600), not in the database, so they are not in the daily backups.
// Settings refer to a secret by an opaque id; the browser only ever learns whether one is saved and its last 4
// characters. One Secrets object per process: every save rewrites the whole file.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const REF = /^[kmo]_[a-f0-9]{16}$/;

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

  /** Save a secret; returns its id. scope: 'k' AI keys, 'm' the email password, 'o' the mail sign-in. */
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
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.map), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
    fs.chmodSync(this.file, 0o600);
  }
}

/** "sk-ant-api03-…abcd" → "…abcd" */
export const hint = (key) => (key && key.length >= 8 ? `…${key.slice(-4)}` : key ? '…' : '');
