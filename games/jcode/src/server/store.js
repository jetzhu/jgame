// SQLite store (node:sqlite). The database lives outside the release tree: $JCODE_DATA/jcode.db (production:
// ~/srv/jcode-data). Migrations are numbered and additive only, because a deploy rollback never downgrades the DB.
//
// Learner progress is derived data: kp_state and level_events are computed by the engine from attempts. When the
// engine or the content changes (a different `derived` key), every learner is replayed from their attempts.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { replay, engineContext, enrich, applyAttempt, challengeStatus, ENGINE_VERSION } from '../engine/mastery.js';

const MIGRATIONS = [
  `CREATE TABLE families (id INTEGER PRIMARY KEY, name TEXT NOT NULL, created_at INTEGER NOT NULL);
   CREATE TABLE users (
     id INTEGER PRIMARY KEY,
     family_id INTEGER REFERENCES families(id) ON DELETE CASCADE,
     role TEXT NOT NULL CHECK (role IN ('admin', 'parent', 'learner')),
     username TEXT UNIQUE COLLATE NOCASE,
     display_name TEXT NOT NULL,
     avatar TEXT,
     pw_hash TEXT,
     pin_hash TEXT,
     locale TEXT,
     grade INTEGER,
     created_at INTEGER NOT NULL,
     disabled INTEGER NOT NULL DEFAULT 0);
   CREATE TABLE invites (
     token_hash TEXT PRIMARY KEY,
     kind TEXT NOT NULL CHECK (kind IN ('admin', 'parent', 'reset')),
     user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
     created_by INTEGER,
     created_at INTEGER NOT NULL,
     expires_at INTEGER NOT NULL,
     used_at INTEGER);
   CREATE TABLE sessions (
     id_hash TEXT PRIMARY KEY,
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     created_at INTEGER NOT NULL,
     expires_at INTEGER NOT NULL);
   CREATE TABLE devices (
     id_hash TEXT PRIMARY KEY,
     family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE,
     created_by INTEGER,
     created_at INTEGER NOT NULL,
     expires_at INTEGER NOT NULL);
   CREATE TABLE attempts (
     id INTEGER PRIMARY KEY,
     learner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     challenge_id TEXT NOT NULL,
     kp_id TEXT NOT NULL,
     outcome TEXT NOT NULL CHECK (outcome IN ('solved', 'wrong', 'revealed')),
     tags TEXT NOT NULL DEFAULT '[]',
     hints INTEGER NOT NULL DEFAULT 0,
     passed INTEGER,
     total INTEGER,
     error_type TEXT,
     choice TEXT,
     code TEXT,
     duration_ms INTEGER,
     source TEXT NOT NULL DEFAULT 'live',
     created_at INTEGER NOT NULL);
   CREATE INDEX attempts_by_learner ON attempts (learner_id, created_at, id);
   CREATE TABLE kp_state (
     learner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     kp_id TEXT NOT NULL,
     state TEXT NOT NULL,
     updated_at INTEGER NOT NULL,
     PRIMARY KEY (learner_id, kp_id));
   CREATE TABLE level_events (
     id INTEGER PRIMARY KEY,
     learner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     kp_id TEXT NOT NULL,
     from_level TEXT NOT NULL,
     to_level TEXT NOT NULL,
     reason TEXT NOT NULL,
     challenge_id TEXT,
     created_at INTEGER NOT NULL);
   CREATE INDEX level_events_by_learner ON level_events (learner_id, created_at);
   CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);`,

  // 2: AI tutor. Every kid question and Coach reply (with the model, tokens and estimated cost of the call), site
  // settings, and per-child switches a parent controls.
  `CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);
   CREATE TABLE tutor_messages (
     id INTEGER PRIMARY KEY,
     learner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     challenge_id TEXT NOT NULL,
     role TEXT NOT NULL CHECK (role IN ('kid', 'coach')),
     content TEXT NOT NULL,
     source TEXT NOT NULL DEFAULT 'ai',
     provider TEXT,
     model TEXT,
     local INTEGER NOT NULL DEFAULT 0,
     input_tokens INTEGER,
     output_tokens INTEGER,
     cache_read INTEGER,
     cache_write INTEGER,
     cost_usd REAL NOT NULL DEFAULT 0,
     latency_ms INTEGER,
     guard TEXT,
     created_at INTEGER NOT NULL);
   CREATE INDEX tutor_by_learner ON tutor_messages (learner_id, created_at);
   CREATE INDEX tutor_by_time ON tutor_messages (created_at);
   ALTER TABLE users ADD COLUMN ai_enabled INTEGER NOT NULL DEFAULT 1;
   ALTER TABLE users ADD COLUMN ai_daily_cap INTEGER;`,

  // 3: starting points. A seed sets starting levels without practice: the warm-up's findings (source 'placement',
  // data {kps: {kp: p}}) or where the kid is in Khan Academy's course (source 'khan', data {unit}); see applySeed.
  `CREATE TABLE seeds (
     id INTEGER PRIMARY KEY,
     learner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     source TEXT NOT NULL CHECK (source IN ('placement', 'khan')),
     data TEXT NOT NULL,
     created_at INTEGER NOT NULL);
   CREATE INDEX seeds_by_learner ON seeds (learner_id, created_at);
   ALTER TABLE users ADD COLUMN khan_unit INTEGER;`,

  // 4: the AI paragraph of a parent's weekly summary (one per child, week and language; written again replaces it).
  // Its cost counts toward the same monthly AI budget as Coach.
  `CREATE TABLE summaries (
     id INTEGER PRIMARY KEY,
     learner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     week_start TEXT NOT NULL,
     locale TEXT NOT NULL,
     text TEXT NOT NULL,
     provider TEXT,
     model TEXT,
     local INTEGER NOT NULL DEFAULT 0,
     input_tokens INTEGER,
     output_tokens INTEGER,
     cost_usd REAL NOT NULL DEFAULT 0,
     latency_ms INTEGER,
     created_at INTEGER NOT NULL);
   CREATE INDEX summaries_by_learner ON summaries (learner_id, week_start, locale, created_at);
   CREATE INDEX summaries_by_time ON summaries (created_at);`,

  // 5: the weekly summary by email. A parent's address counts only once confirmed (a link in a first email), so a
  // typo never sends a child's progress to a stranger. email_off is the token of the "stop these emails" link.
  // mail_log: every email sent or tried (a weekly one is sent once per parent and week; failures are retried a few times).
  `ALTER TABLE users ADD COLUMN email TEXT;
   ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE users ADD COLUMN email_token TEXT;
   ALTER TABLE users ADD COLUMN email_token_expires INTEGER;
   ALTER TABLE users ADD COLUMN email_off TEXT;
   ALTER TABLE users ADD COLUMN weekly_email INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE users ADD COLUMN weekly_ai INTEGER NOT NULL DEFAULT 1;
   ALTER TABLE users ADD COLUMN weekly_since INTEGER;
   CREATE TABLE mail_log (
     id INTEGER PRIMARY KEY,
     user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
     kind TEXT NOT NULL,
     week_start TEXT,
     to_addr TEXT NOT NULL,
     status TEXT NOT NULL CHECK (status IN ('sent', 'failed')),
     error TEXT,
     created_at INTEGER NOT NULL);
   CREATE INDEX mail_log_by_user ON mail_log (user_id, kind, week_start);`,
  // 8: the playground's saved programs ("My programs"); `example` is the example a program started from
  `CREATE TABLE programs (
     id INTEGER PRIMARY KEY,
     learner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     name TEXT NOT NULL,
     code TEXT NOT NULL,
     example TEXT,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL);
   CREATE INDEX programs_by_learner ON programs (learner_id, updated_at);`,
  // 9: where each family's Coach answers come from. family_ai.settings (JSON): {mode: 'basic'|'own'|'home', own:
  // provider (its key in secrets.json, f_…), own_cap_usd, home: {base_url, model}}; plan_monthly: questions a month
  // on the site's paid AI that the site admin gives this family (null none, -1 no limit). tier on each AI call says
  // whose AI answered: 'own' (the family's key), 'home' (the family's own computer), 'plan' (the site's paid AI),
  // 'basic' (the site's local AI); older rows have none. wait_ms: time spent waiting for the Basic tutor.
  `CREATE TABLE family_ai (
     family_id INTEGER PRIMARY KEY REFERENCES families(id) ON DELETE CASCADE,
     settings TEXT NOT NULL DEFAULT '{}',
     plan_monthly INTEGER,
     updated_at INTEGER NOT NULL);
   ALTER TABLE tutor_messages ADD COLUMN tier TEXT;
   ALTER TABLE tutor_messages ADD COLUMN wait_ms INTEGER;
   ALTER TABLE summaries ADD COLUMN tier TEXT;`,
];

const json = (s, fallback) => {
  try {
    return JSON.parse(s);
  } catch {
    return fallback;
  }
};

export class Store {
  /**
   * @param dir      data directory (created if missing)
   * @param content  compiled content (public/content.json); needed for the engine
   * @param opts     {now: () => ms (tests), contentHash, derive: false to skip the replay check (admin tool)}
   */
  constructor(dir, content, { now = Date.now, contentHash = '', derive = true } = {}) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.dir = dir;
    this.file = path.join(dir, 'jcode.db');
    this.db = new DatabaseSync(this.file);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
    this.content = content;
    this.ctx = engineContext(content);
    this.now = now;
    this.migrate();
    if (derive) this.ensureDerived(`${ENGINE_VERSION}:${contentHash}`);
  }

  close() {
    this.db.close();
  }

  migrate() {
    const v = this.db.prepare('PRAGMA user_version').get().user_version;
    for (let i = v; i < MIGRATIONS.length; i++) {
      this.tx(() => {
        this.db.exec(MIGRATIONS[i]);
        this.db.exec(`PRAGMA user_version = ${i + 1}`);
      });
    }
  }

  tx(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  q(sql) {
    return this.db.prepare(sql);
  }

  // ------------------------------------------------------------------------------------------ meta + derived data

  meta(key, value) {
    if (value === undefined) return this.q('SELECT value FROM meta WHERE key = ?').get(key)?.value ?? null;
    this.q('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, String(value));
  }

  /** Recompute every learner's progress if the engine or content changed since it was last derived. */
  ensureDerived(key) {
    if (this.meta('derived') === key) return false;
    for (const { id } of this.q("SELECT id FROM users WHERE role = 'learner'").all()) this.rederive(id);
    this.meta('derived', key);
    return true;
  }

  /** Replay one learner's attempts (and seeds) into kp_state and level_events. */
  rederive(learnerId) {
    const attempts = this.q('SELECT challenge_id, outcome, tags, hints, created_at FROM attempts WHERE learner_id = ? ORDER BY created_at, id')
      .all(learnerId)
      .map((a) => ({ challenge_id: a.challenge_id, outcome: a.outcome, tags: json(a.tags, []), hints: a.hints, at: a.created_at }));
    const r = replay(attempts, this.content, undefined, this.seeds(learnerId));
    this.tx(() => {
      this.q('DELETE FROM kp_state WHERE learner_id = ?').run(learnerId);
      this.q('DELETE FROM level_events WHERE learner_id = ?').run(learnerId);
      const put = this.q('INSERT INTO kp_state (learner_id, kp_id, state, updated_at) VALUES (?, ?, ?, ?)');
      for (const [kp, s] of Object.entries(r.states)) put.run(learnerId, kp, JSON.stringify(s), s.last ?? this.now());
      const ev = this.q('INSERT INTO level_events (learner_id, kp_id, from_level, to_level, reason, challenge_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
      for (const e of r.events) ev.run(learnerId, e.kp, e.from, e.to, JSON.stringify(reasonOf(e)), e.challenge_id, e.at ?? this.now());
    });
    return r;
  }

  // ------------------------------------------------------------------------------------------ families and users

  createFamily(name) {
    return Number(this.q('INSERT INTO families (name, created_at) VALUES (?, ?)').run(name, this.now()).lastInsertRowid);
  }

  createUser(u) {
    const r = this.q(
      'INSERT INTO users (family_id, role, username, display_name, avatar, pw_hash, pin_hash, locale, grade, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(u.family_id ?? null, u.role, u.username ?? null, u.display_name, u.avatar ?? null, u.pw_hash ?? null, u.pin_hash ?? null, u.locale ?? null, u.grade ?? null, this.now());
    return Number(r.lastInsertRowid);
  }

  user(id) {
    return this.q('SELECT * FROM users WHERE id = ? AND disabled = 0').get(id) ?? null;
  }

  userByName(username) {
    return this.q('SELECT * FROM users WHERE username = ? AND disabled = 0').get(username) ?? null;
  }

  updateUser(id, fields) {
    const allowed = ['display_name', 'avatar', 'pw_hash', 'pin_hash', 'locale', 'grade', 'disabled', 'ai_enabled', 'ai_daily_cap', 'khan_unit',
      'email', 'email_verified', 'email_token', 'email_token_expires', 'email_off', 'weekly_email', 'weekly_ai', 'weekly_since'];
    const keys = Object.keys(fields).filter((k) => allowed.includes(k));
    if (!keys.length) return;
    this.q(`UPDATE users SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => fields[k] ?? null), id);
  }

  family(id) {
    return this.q('SELECT * FROM families WHERE id = ?').get(id) ?? null;
  }

  learners(familyId) {
    return this.q("SELECT id, display_name, avatar, grade, locale, created_at FROM users WHERE family_id = ? AND role = 'learner' AND disabled = 0 ORDER BY id").all(familyId);
  }

  families() {
    return this.q(
      `SELECT f.id, f.name, f.created_at,
              (SELECT COUNT(*) FROM users u WHERE u.family_id = f.id AND u.role = 'learner' AND u.disabled = 0) AS learners,
              (SELECT group_concat(username, ', ') FROM users u WHERE u.family_id = f.id AND u.role != 'learner') AS parents
       FROM families f ORDER BY f.id`,
    ).all();
  }

  // ------------------------------------------------------------------------------------------ tokens: invites, sessions, devices

  addInvite(hash, kind, { userId = null, createdBy = null, ttlMs }) {
    this.q('INSERT INTO invites (token_hash, kind, user_id, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)').run(hash, kind, userId, createdBy, this.now(), this.now() + ttlMs);
  }

  invite(hash) {
    const i = this.q('SELECT * FROM invites WHERE token_hash = ?').get(hash);
    return i && !i.used_at && i.expires_at > this.now() ? i : null;
  }

  /**
   * A reset link asked for by email (userId), or a stand-in for an unknown account (userId null, already expired), so
   * every "forgot password" request does the same database write. Each write also clears the stand-ins before it.
   */
  addEmailReset(hash, userId, ttlMs) {
    this.tx(() => {
      this.q("DELETE FROM invites WHERE kind = 'reset' AND user_id IS NULL AND expires_at <= ?").run(this.now());
      this.addInvite(hash, 'reset', { userId, ttlMs: userId ? ttlMs : 0 });
    });
  }

  /**
   * Reset links asked for by email that are still open. Those are the short ones (at most maxTtlMs): links the admin
   * made, on the page or with scripts/admin.mjs (24 hours), never count, so an unused one can't hold back an email.
   */
  openEmailResets(userId, maxTtlMs) {
    return Number(
      this.q("SELECT COUNT(*) AS n FROM invites WHERE kind = 'reset' AND user_id = ? AND created_by IS NULL AND used_at IS NULL AND expires_at > ? AND expires_at - created_at <= ?").get(userId, this.now(), maxTtlMs).n,
    );
  }

  /** End every reset link of a user that is still open (after one of them is used). */
  dropResetsOf(userId) {
    this.q("UPDATE invites SET used_at = ? WHERE kind = 'reset' AND user_id = ? AND used_at IS NULL").run(this.now(), userId);
  }

  useInvite(hash) {
    return this.q('UPDATE invites SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?').run(this.now(), hash, this.now()).changes === 1;
  }

  addSession(hash, userId, ttlMs) {
    this.q('DELETE FROM sessions WHERE expires_at < ?').run(this.now());
    this.q('INSERT INTO sessions (id_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(hash, userId, this.now(), this.now() + ttlMs);
  }

  sessionUser(hash) {
    return this.q('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id_hash = ? AND s.expires_at > ? AND u.disabled = 0').get(hash, this.now()) ?? null;
  }

  dropSession(hash) {
    this.q('DELETE FROM sessions WHERE id_hash = ?').run(hash);
  }

  dropSessionsOf(userId) {
    this.q('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }

  addDevice(hash, familyId, createdBy, ttlMs) {
    this.q('INSERT INTO devices (id_hash, family_id, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').run(hash, familyId, createdBy, this.now(), this.now() + ttlMs);
  }

  deviceFamily(hash) {
    return this.q('SELECT family_id FROM devices WHERE id_hash = ? AND expires_at > ?').get(hash, this.now())?.family_id ?? null;
  }

  dropDevice(hash) {
    this.q('DELETE FROM devices WHERE id_hash = ?').run(hash);
  }

  // ------------------------------------------------------------------------------------------ attempts and progress

  /** Record an attempt and update progress. Returns {attempt_id, events, status}. */
  recordAttempt(learnerId, a) {
    const ch = this.content.challenges[a.challenge_id];
    if (!ch) throw new Error('unknown challenge');
    return this.tx(() => {
      const at = this.now();
      const status = this.challengeStatuses(learnerId, a.challenge_id)[a.challenge_id];
      const full = enrich({ ...a, at }, ch, status);
      const kps = [ch.kp, ...(ch.also || []), ...(a.tags || []).flatMap((t) => this.content.misconceptions[t]?.kps || [])];
      const states = this.kpStates(learnerId, kps);
      const r = applyAttempt(states, full, this.ctx);
      const id = Number(
        this.q(
          'INSERT INTO attempts (learner_id, challenge_id, kp_id, outcome, tags, hints, passed, total, error_type, choice, code, duration_ms, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        ).run(learnerId, a.challenge_id, ch.kp, a.outcome, JSON.stringify(a.tags || []), a.hints || 0, a.passed ?? null, a.total ?? null, a.error_type ?? null, a.choice ?? null, a.code ?? null, a.duration_ms ?? null, a.source === 'placement' ? 'placement' : 'live', at).lastInsertRowid,
      );
      const put = this.q(
        'INSERT INTO kp_state (learner_id, kp_id, state, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (learner_id, kp_id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at',
      );
      for (const [kp, s] of Object.entries(r.states)) put.run(learnerId, kp, JSON.stringify(s), at);
      const ev = this.q('INSERT INTO level_events (learner_id, kp_id, from_level, to_level, reason, challenge_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
      for (const e of r.events) ev.run(learnerId, e.kp, e.from, e.to, JSON.stringify(reasonOf(e)), a.challenge_id, at);
      return { attempt_id: id, events: r.events, status: challengeStatus(status, full), states: r.states };
    });
  }

  /** Attempts made before signing in (browser progress): stored, then the learner is replayed in time order. */
  importAttempts(learnerId, list) {
    const ins = this.q('INSERT INTO attempts (learner_id, challenge_id, kp_id, outcome, tags, hints, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    let n = 0;
    this.tx(() => {
      for (const a of list) {
        const ch = this.content.challenges[a.challenge_id];
        if (!ch) continue;
        ins.run(learnerId, a.challenge_id, ch.kp, a.outcome, JSON.stringify(a.tags || []), a.hints || 0, 'import', a.at);
        n++;
      }
    });
    this.rederive(learnerId);
    return n;
  }

  /** Seeds in time order: [{source, unit | kps, at}]. */
  seeds(learnerId) {
    return this.q('SELECT source, data, created_at FROM seeds WHERE learner_id = ? ORDER BY created_at, id')
      .all(learnerId)
      .map((r) => ({ ...json(r.data, {}), source: r.source, at: r.created_at }));
  }

  /** Add a seed (the warm-up's findings, or a new Khan unit) and replay the learner. */
  addSeed(learnerId, source, data) {
    this.q('INSERT INTO seeds (learner_id, source, data, created_at) VALUES (?, ?, ?, ?)').run(learnerId, source, JSON.stringify(data), this.now());
    return this.rederive(learnerId);
  }

  /** The last warm-up: {at, kps} or null. */
  lastPlacement(learnerId) {
    const r = this.q("SELECT data, created_at FROM seeds WHERE learner_id = ? AND source = 'placement' ORDER BY created_at DESC, id DESC LIMIT 1").get(learnerId);
    return r ? { at: r.created_at, ...json(r.data, {}) } : null;
  }

  kpStates(learnerId, kps = null) {
    const rows = kps
      ? this.q(`SELECT kp_id, state FROM kp_state WHERE learner_id = ? AND kp_id IN (${kps.map(() => '?').join(',')})`).all(learnerId, ...kps)
      : this.q('SELECT kp_id, state FROM kp_state WHERE learner_id = ?').all(learnerId);
    return Object.fromEntries(rows.map((r) => [r.kp_id, json(r.state, null)]).filter(([, s]) => s));
  }

  /** Per-challenge status from the attempts (all challenges, or one). */
  challengeStatuses(learnerId, challengeId = null) {
    const rows = challengeId
      ? this.q('SELECT challenge_id, outcome, hints FROM attempts WHERE learner_id = ? AND challenge_id = ? ORDER BY created_at, id').all(learnerId, challengeId)
      : this.q('SELECT challenge_id, outcome, hints FROM attempts WHERE learner_id = ? ORDER BY created_at, id').all(learnerId);
    const c = {};
    for (const r of rows) c[r.challenge_id] = challengeStatus(c[r.challenge_id], r);
    return c;
  }

  history(learnerId, limit = 20) {
    return this.q('SELECT challenge_id, outcome, tags, hints, created_at FROM attempts WHERE learner_id = ? ORDER BY created_at DESC, id DESC LIMIT ?')
      .all(learnerId, limit)
      .reverse()
      .map((a) => ({ challenge_id: a.challenge_id, outcome: a.outcome, tags: json(a.tags, []), hints: a.hints, at: a.created_at }));
  }

  /** What the browser needs to show progress and pick the next challenge. */
  progress(learnerId) {
    return { c: this.challengeStatuses(learnerId), states: this.kpStates(learnerId), history: this.history(learnerId), placement_at: this.lastPlacement(learnerId)?.at ?? null };
  }

  /** For parents: recent attempts with code, and recent level changes. */
  activity(learnerId, limit = 30) {
    const attempts = this.q(
      'SELECT id, challenge_id, kp_id, outcome, tags, hints, passed, total, error_type, choice, code, source, created_at FROM attempts WHERE learner_id = ? ORDER BY created_at DESC, id DESC LIMIT ?',
    )
      .all(learnerId, limit)
      .map((a) => ({ ...a, tags: json(a.tags, []) }));
    const levels = this.q('SELECT kp_id, from_level, to_level, reason, challenge_id, created_at FROM level_events WHERE learner_id = ? ORDER BY created_at DESC, id DESC LIMIT ?')
      .all(learnerId, limit)
      .map((e) => ({ ...e, reason: json(e.reason, {}) }));
    const total = this.q('SELECT COUNT(*) AS n, MIN(created_at) AS first, MAX(created_at) AS last FROM attempts WHERE learner_id = ?').get(learnerId);
    // the last 14 days, by the server's local date: [{day: 'YYYY-MM-DD', n, solved}]
    const daily = this.q(
      `SELECT date(created_at / 1000, 'unixepoch', 'localtime') AS day, COUNT(*) AS n, SUM(outcome = 'solved') AS solved
       FROM attempts WHERE learner_id = ? AND created_at >= ? GROUP BY day ORDER BY day`,
    ).all(learnerId, this.now() - 15 * 86400000);
    return { attempts, levels, total, daily };
  }

  // ------------------------------------------------------------------------------------------ settings + tutor log

  setting(key, fallback = null) {
    const row = this.q('SELECT value FROM settings WHERE key = ?').get(key);
    return row ? json(row.value, fallback) : fallback;
  }

  setSetting(key, value) {
    this.q('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').run(
      key,
      JSON.stringify(value),
      this.now(),
    );
  }

  addTutorMessage(m) {
    const r = this.q(
      `INSERT INTO tutor_messages (learner_id, challenge_id, role, content, source, provider, model, local, input_tokens, output_tokens,
         cache_read, cache_write, cost_usd, latency_ms, guard, created_at, tier, wait_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      m.learner_id,
      m.challenge_id,
      m.role,
      m.content,
      m.source ?? 'ai',
      m.provider ?? null,
      m.model ?? null,
      m.local ? 1 : 0,
      m.input_tokens ?? null,
      m.output_tokens ?? null,
      m.cache_read ?? null,
      m.cache_write ?? null,
      m.cost_usd ?? 0,
      m.latency_ms ?? null,
      m.guard ? JSON.stringify(m.guard) : null,
      m.created_at ?? this.now(),
      m.tier ?? null,
      m.wait_ms ?? null,
    );
    return Number(r.lastInsertRowid);
  }

  // ------------------------------------------------------------------------------------------ saved programs

  /** A kid's playground programs, most recently changed first. */
  programs(learnerId) {
    return this.q('SELECT id, name, code, example, created_at, updated_at FROM programs WHERE learner_id = ? ORDER BY updated_at DESC, id DESC').all(learnerId);
  }

  program(learnerId, id) {
    return this.q('SELECT id, name, code, example, created_at, updated_at FROM programs WHERE learner_id = ? AND id = ?').get(learnerId, id) ?? null;
  }

  programCount(learnerId) {
    return Number(this.q('SELECT COUNT(*) AS n FROM programs WHERE learner_id = ?').get(learnerId).n);
  }

  addProgram(learnerId, { name, code, example = null }) {
    const at = this.now();
    const r = this.q('INSERT INTO programs (learner_id, name, code, example, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(learnerId, name, code, example, at, at);
    return this.program(learnerId, Number(r.lastInsertRowid));
  }

  /** Change a program's name and/or code; null if it isn't this kid's. */
  updateProgram(learnerId, id, { name, code }) {
    const p = this.program(learnerId, id);
    if (!p) return null;
    this.q('UPDATE programs SET name = ?, code = ?, updated_at = ? WHERE id = ? AND learner_id = ?').run(name ?? p.name, code ?? p.code, this.now(), id, learnerId);
    return this.program(learnerId, id);
  }

  deleteProgram(learnerId, id) {
    return Number(this.q('DELETE FROM programs WHERE id = ? AND learner_id = ?').run(id, learnerId).changes) > 0;
  }

  /** This kid's recent conversation about one challenge, oldest first. */
  tutorThread(learnerId, challengeId, since, limit = 20) {
    return this.q(
      'SELECT id, role, content, source, tier, created_at FROM tutor_messages WHERE learner_id = ? AND challenge_id = ? AND created_at >= ? ORDER BY created_at DESC, id DESC LIMIT ?',
    )
      .all(learnerId, challengeId, since, limit)
      .reverse();
  }

  /**
   * Coach replies written by a model since `since`, for the daily limits: on the site's cloud AI, the site's local AI,
   * the family's own key and the family's home AI (the last two cost the site nothing).
   */
  tutorCount(learnerId, since) {
    const r = this.q(
      `SELECT COALESCE(SUM(local = 0 AND COALESCE(tier, '') NOT IN ('own', 'home')), 0) AS cloud,
              COALESCE(SUM(local = 1 AND COALESCE(tier, '') NOT IN ('own', 'home')), 0) AS local,
              COALESCE(SUM(tier = 'own'), 0) AS own, COALESCE(SUM(tier = 'home'), 0) AS home
       FROM tutor_messages WHERE learner_id = ? AND role = 'coach' AND source = 'ai' AND created_at >= ?`,
    ).get(learnerId, since);
    return { cloud: Number(r.cloud), local: Number(r.local), own: Number(r.own), home: Number(r.home) };
  }

  /** Estimated $ the site spent on AI calls (Coach and weekly summaries) since `since`: not families' own keys. */
  aiCost(since) {
    const coach = this.q("SELECT COALESCE(SUM(cost_usd), 0) AS c FROM tutor_messages WHERE created_at >= ? AND COALESCE(tier, '') NOT IN ('own', 'home')").get(since).c;
    const summaries = this.q("SELECT COALESCE(SUM(cost_usd), 0) AS c FROM summaries WHERE created_at >= ? AND COALESCE(tier, '') NOT IN ('own', 'home')").get(since).c;
    return Number(coach) + Number(summaries);
  }

  /** Estimated $ a family spent on its own AI key since `since` (Coach and weekly summaries). */
  familyOwnCost(familyId, since) {
    const coach = this.q(
      "SELECT COALESCE(SUM(t.cost_usd), 0) AS c FROM tutor_messages t JOIN users u ON u.id = t.learner_id WHERE u.family_id = ? AND t.tier = 'own' AND t.created_at >= ?",
    ).get(familyId, since).c;
    const summaries = this.q(
      "SELECT COALESCE(SUM(s.cost_usd), 0) AS c FROM summaries s JOIN users u ON u.id = s.learner_id WHERE u.family_id = ? AND s.tier = 'own' AND s.created_at >= ?",
    ).get(familyId, since).c;
    return Number(coach) + Number(summaries);
  }

  /** Coach answers from the site's paid AI on a family's plan since `since`. */
  familyPlanCount(familyId, since) {
    return Number(
      this.q("SELECT COUNT(*) AS n FROM tutor_messages t JOIN users u ON u.id = t.learner_id WHERE u.family_id = ? AND t.role = 'coach' AND t.model IS NOT NULL AND t.tier = 'plan' AND t.created_at >= ?").get(
        familyId,
        since,
      ).n,
    );
  }

  /** Basic-tutor answers per family since `since` (for the fair queue: the family that has used the least goes first). */
  familyBasicCount(familyId, since) {
    return Number(
      this.q("SELECT COUNT(*) AS n FROM tutor_messages t JOIN users u ON u.id = t.learner_id WHERE u.family_id = ? AND t.role = 'coach' AND t.source = 'ai' AND t.tier = 'basic' AND t.created_at >= ?").get(
        familyId,
        since,
      ).n,
    );
  }

  /** A family's AI settings: {settings, plan_monthly} (defaults when none saved). */
  familyAi(familyId) {
    const r = this.q('SELECT settings, plan_monthly FROM family_ai WHERE family_id = ?').get(familyId);
    return { settings: r ? json(r.settings, {}) : {}, plan_monthly: r?.plan_monthly ?? null };
  }

  setFamilyAiSettings(familyId, settings) {
    this.q(
      `INSERT INTO family_ai (family_id, settings, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (family_id) DO UPDATE SET settings = excluded.settings, updated_at = excluded.updated_at`,
    ).run(familyId, JSON.stringify(settings), this.now());
  }

  setFamilyPlan(familyId, planMonthly) {
    this.q(
      `INSERT INTO family_ai (family_id, plan_monthly, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (family_id) DO UPDATE SET plan_monthly = excluded.plan_monthly, updated_at = excluded.updated_at`,
    ).run(familyId, planMonthly, this.now());
  }

  /** Every saved family AI key id (to forget the ones no longer used). */
  familyKeyRefs() {
    return this.q('SELECT settings FROM family_ai')
      .all()
      .map((r) => json(r.settings, {})?.own?.key_ref)
      .filter(Boolean);
  }

  /** For the site admin: each family's AI use since `since`, by whose AI answered. */
  familyAiUsage(since) {
    const rows = this.q(
      `SELECT f.id AS family_id, f.name,
              COALESCE(SUM(t.role = 'coach' AND t.source = 'ai' AND t.tier = 'own'), 0) AS own,
              COALESCE(SUM(t.role = 'coach' AND t.source = 'ai' AND t.tier = 'home'), 0) AS home,
              COALESCE(SUM(t.role = 'coach' AND t.source = 'ai' AND t.tier = 'plan'), 0) AS plan,
              COALESCE(SUM(t.role = 'coach' AND t.source = 'ai' AND (t.tier = 'basic' OR (t.tier IS NULL AND t.local = 1))), 0) AS basic,
              COALESCE(SUM(t.role = 'coach' AND t.source = 'ai' AND t.tier IS NULL AND t.local = 0), 0) AS site_cloud,
              COALESCE(SUM(t.role = 'coach' AND t.source = 'hint' AND t.guard LIKE '%"reason":"busy"%'), 0) AS busy,
              COALESCE(SUM(CASE WHEN COALESCE(t.tier, '') NOT IN ('own', 'home') THEN t.cost_usd ELSE 0 END), 0) AS site_cost_usd,
              COALESCE(SUM(CASE WHEN t.tier = 'own' THEN t.cost_usd ELSE 0 END), 0) AS own_cost_usd,
              CAST(AVG(CASE WHEN t.tier = 'basic' THEN t.wait_ms END) AS INTEGER) AS avg_wait_ms
       FROM families f
       LEFT JOIN users u ON u.family_id = f.id AND u.role = 'learner'
       LEFT JOIN tutor_messages t ON t.learner_id = u.id AND t.created_at >= ?
       GROUP BY f.id ORDER BY f.id`,
    ).all(since);
    return rows.map((r) => ({ ...r, ...this.familyAi(r.family_id) }));
  }

  /** Coach answers that fell back to a hint because the Basic tutor was busy, per family, since `since`. */
  familyBusyCount(familyId, since, until = Number.MAX_SAFE_INTEGER) {
    return Number(
      this.q(
        `SELECT COUNT(*) AS n FROM tutor_messages t JOIN users u ON u.id = t.learner_id
         WHERE u.family_id = ? AND t.role = 'coach' AND t.source = 'hint' AND t.guard LIKE '%"reason":"busy"%' AND t.created_at >= ? AND t.created_at < ?`,
      ).get(familyId, since, until).n,
    );
  }

  // ------------------------------------------------------------------------------------------ weekly summaries

  /** The latest AI paragraph for a child's week in one language, or null. */
  summary(learnerId, weekStart, locale) {
    return this.q('SELECT text, model, local, created_at FROM summaries WHERE learner_id = ? AND week_start = ? AND locale = ? ORDER BY created_at DESC, id DESC LIMIT 1').get(learnerId, weekStart, locale) || null;
  }

  /** How many AI paragraphs were written for this child's week (any language): a cap against runaway costs. */
  summaryCount(learnerId, weekStart) {
    return Number(this.q('SELECT COUNT(*) AS n FROM summaries WHERE learner_id = ? AND week_start = ?').get(learnerId, weekStart).n);
  }

  addSummary(m) {
    this.q(
      `INSERT INTO summaries (learner_id, week_start, locale, text, provider, model, local, input_tokens, output_tokens, cost_usd, latency_ms, created_at, tier)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(m.learner_id, m.week_start, m.locale, m.text, m.provider ?? null, m.model ?? null, m.local ? 1 : 0, m.input_tokens ?? null, m.output_tokens ?? null, m.cost_usd ?? 0, m.latency_ms ?? null, this.now(), m.tier ?? null);
  }

  /** For the admin page: totals by model since `since`, and the latest calls. */
  aiUsage(since, limit = 20) {
    const byModel = this.q(
      `SELECT provider, model, local, COUNT(*) AS calls, COALESCE(SUM(input_tokens), 0) AS input_tokens, COALESCE(SUM(output_tokens), 0) AS output_tokens,
              COALESCE(SUM(cost_usd), 0) AS cost_usd, CAST(AVG(latency_ms) AS INTEGER) AS avg_latency_ms
       FROM (SELECT provider, model, local, input_tokens, output_tokens, cost_usd, latency_ms FROM tutor_messages WHERE role = 'coach' AND model IS NOT NULL AND created_at >= ? AND COALESCE(tier, '') NOT IN ('own', 'home')
             UNION ALL SELECT provider, model, local, input_tokens, output_tokens, cost_usd, latency_ms FROM summaries WHERE model IS NOT NULL AND created_at >= ? AND COALESCE(tier, '') NOT IN ('own', 'home'))
       GROUP BY provider, model, local ORDER BY cost_usd DESC`,
    ).all(since, since);
    const recent = this.q(
      `SELECT t.created_at, t.source, t.provider, t.model, t.local, t.tier, t.wait_ms, t.input_tokens, t.output_tokens, t.cost_usd, t.latency_ms, t.guard, u.display_name AS learner
       FROM tutor_messages t JOIN users u ON u.id = t.learner_id WHERE t.role = 'coach' ORDER BY t.created_at DESC, t.id DESC LIMIT ?`,
    )
      .all(limit)
      .map((r) => ({ ...r, guard: json(r.guard, null) }));
    return { by_model: byModel, recent };
  }

  /** A parent's view of a child's Coach conversations, newest first. */
  /** For parents: each challenge a child has tried, with when it was last tried and first solved, and its last result. */
  challengeActivity(learnerId) {
    return this.q(
      `SELECT a.challenge_id, COUNT(*) AS n, MAX(a.created_at) AS last_at, MIN(CASE WHEN a.outcome = 'solved' THEN a.created_at END) AS solved_at,
              MAX(a.source = 'placement') AS warmup,
              (SELECT b.outcome FROM attempts b WHERE b.learner_id = a.learner_id AND b.challenge_id = a.challenge_id ORDER BY b.created_at DESC, b.id DESC LIMIT 1) AS last_outcome
       FROM attempts a WHERE a.learner_id = ? GROUP BY a.challenge_id ORDER BY last_at DESC`,
    ).all(learnerId);
  }

  /** For parents: every try at one challenge, oldest first, with what the site told the child (results, mix-ups). */
  challengeAttempts(learnerId, challengeId, limit = 60) {
    return this.q(
      `SELECT id, outcome, tags, hints, passed, total, error_type, choice, code, source, duration_ms, created_at FROM attempts
       WHERE learner_id = ? AND challenge_id = ? ORDER BY created_at DESC, id DESC LIMIT ?`,
    )
      .all(learnerId, challengeId, limit)
      .reverse()
      .map((a) => ({ ...a, tags: json(a.tags, []) }));
  }

  tutorTranscript(learnerId, limit = 60, challengeId = null) {
    if (challengeId)
      return this.q('SELECT challenge_id, role, content, source, model, tier, created_at FROM tutor_messages WHERE learner_id = ? AND challenge_id = ? ORDER BY created_at, id LIMIT ?').all(
        learnerId,
        challengeId,
        limit,
      );
    return this.q('SELECT challenge_id, role, content, source, model, tier, created_at FROM tutor_messages WHERE learner_id = ? ORDER BY created_at DESC, id DESC LIMIT ?').all(
      learnerId,
      limit,
    );
  }

  // ------------------------------------------------------------------------------------------ email

  userByEmailToken(hash) {
    return this.q('SELECT * FROM users WHERE email_token = ? AND email_token_expires > ?').get(hash, this.now()) ?? null;
  }

  userByEmailOff(token) {
    return token ? (this.q('SELECT * FROM users WHERE email_off = ?').get(token) ?? null) : null;
  }

  /** Parent accounts whose confirmed address this is (case ignored): for "forgot password". */
  parentsByEmail(email) {
    return this.q(
      `SELECT * FROM users WHERE role IN ('admin', 'parent') AND disabled = 0 AND email_verified = 1 AND email IS NOT NULL AND lower(email) = lower(?) ORDER BY id LIMIT 5`,
    ).all(email);
  }

  /** Every parent account, for the admin page (no secrets). */
  parentAccounts() {
    return this.q(
      `SELECT id, family_id, role, username, display_name, email_verified, disabled FROM users WHERE role IN ('admin', 'parent') ORDER BY family_id, id`,
    ).all();
  }

  /** Parents who asked for the weekly email at a confirmed address. */
  weeklyRecipients() {
    return this.q(
      `SELECT * FROM users WHERE role IN ('admin', 'parent') AND disabled = 0 AND weekly_email = 1 AND email_verified = 1 AND email IS NOT NULL ORDER BY id`,
    ).all();
  }

  addMailLog(m) {
    this.q('INSERT INTO mail_log (user_id, kind, week_start, to_addr, status, error, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      m.user_id ?? null,
      m.kind,
      m.week_start ?? null,
      m.to_addr,
      m.status,
      m.error ? String(m.error).slice(0, 300) : null,
      this.now(),
    );
  }

  /** {sent, failed} counts of one kind of email to a user for a week. */
  mailStatus(userId, kind, weekStart) {
    const rows = this.q('SELECT status, COUNT(*) AS n FROM mail_log WHERE user_id = ? AND kind = ? AND week_start IS ? GROUP BY status').all(userId, kind, weekStart);
    const out = { sent: 0, failed: 0 };
    for (const r of rows) out[r.status] = Number(r.n);
    return out;
  }

  /** Emails sent to a user since a time (any kind): for rate limits. */
  mailCount(userId, since) {
    return Number(this.q('SELECT COUNT(*) AS n FROM mail_log WHERE user_id = ? AND created_at >= ?').get(userId, since).n);
  }

  lastMail(userId, kind) {
    return this.q('SELECT kind, week_start, status, error, created_at FROM mail_log WHERE user_id = ? AND kind = ? ORDER BY id DESC LIMIT 1').get(userId, kind) ?? null;
  }

  recentMail(limit = 20) {
    return this.q(
      `SELECT m.kind, m.week_start, m.status, m.error, m.created_at, u.username FROM mail_log m LEFT JOIN users u ON u.id = m.user_id ORDER BY m.id DESC LIMIT ?`,
    ).all(limit);
  }

  // ------------------------------------------------------------------------------------------ backups

  /** A dated snapshot (VACUUM INTO) once a day; keeps the newest `keep`. */
  backup(keep = 14) {
    const dir = path.join(this.dir, 'backups');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const day = new Date(this.now()).toISOString().slice(0, 10);
    const file = path.join(dir, `jcode-${day}.db`);
    if (fs.existsSync(file)) return null;
    this.db.prepare('VACUUM INTO ?').run(file);
    const old = fs.readdirSync(dir).filter((f) => /^jcode-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().slice(0, -keep);
    for (const f of old) fs.rmSync(path.join(dir, f));
    return file;
  }
}

/** The explainable part of a level event (NFR-8). */
export function reasonOf(e) {
  return { rule: e.rule, p: e.p, successes: e.successes, write_success: e.write_success };
}
