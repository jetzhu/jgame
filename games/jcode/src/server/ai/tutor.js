// The AI tutor ("Coach"): settings, budgets, whose AI answers, guardrails, and the fall back to authored hints.
//
// Whose AI answers a kid's question, in order (each skipped when it can't be used or its limit is reached):
//   1. own    the family's own AI key (Claude or an OpenAI-compatible cloud service). Their money: only their
//             monthly $ limit and a parent's per-kid limit apply.
//   2. plan   the site's paid (cloud) AI: for families the site admin gave an allowance ("Site plan"), or for every
//             family when the admin chose so (cloud_for 'all'). The site's monthly $ cap and daily limits apply.
//   3. basic  the site's local AI ("Basic tutor"): free, a smaller model. A fair queue shares it: a few answers at a
//             time, the family that has used it least today first, and a kid who would wait too long gets the
//             written hint straight away.
//   A family can also use an AI on its own computer ("home"): the kid's browser talks to it (the server can't reach
//   a home network). The server writes the request without the reference solution, then checks and logs the reply
//   (prepareHome / finishHome). If the browser can't reach it, the question comes here and goes down the list above.
//
// Every reply is checked (guard.js); one that fails is asked for once more with a stricter instruction, then replaced
// by the next authored hint. Every question and reply is logged (tutor_messages) with whose AI answered (tier), the
// model, tokens and estimated cost; parents can read them.
import crypto from 'node:crypto';
import { createProvider, usable, keyFor, keySource, mockAllowed, KEY_ENV, testProvider, useSecrets, publicHostProblem } from './providers.js';
import { Secrets, REF, hint } from './secrets.js';
import { checkReply, cleanReply } from './guard.js';
import { cleanSsh, tunnelUrl } from '../../shared/ssh.js';
import { systemPrompt, userTurn, STRICTER, summarySystem, summaryTurn, checkSummary } from './prompt.js';

/** $ per million tokens: [input, output, cache read, cache write (5 min)]. Editable on the admin page. */
export const CLAUDE_PRICES = {
  'claude-opus-5-5': [4, 20, 0.2, 5],
  'claude-sonnet-5-5': [2, 10, 0.1, 2.5],
  'claude-haiku-5-5': [0.1, 0.5, 0.01, 0.125],
};

const priced = (model) => {
  const [price_in, price_out, price_cache_read, price_cache_write] = CLAUDE_PRICES[model] || [0, 0, 0, 0];
  return { price_in, price_out, price_cache_read, price_cache_write };
};

export const DEFAULT_PROVIDER = { kind: 'anthropic', model: 'claude-opus-5-5', base_url: '', key_env: 'ANTHROPIC_API_KEY', local: false, ...priced('claude-opus-5-5') };
export const NO_PROVIDER = { kind: 'none', model: '', base_url: '', key_env: '', key_ref: '', local: false, price_in: 0, price_out: 0, price_cache_read: 0, price_cache_write: 0 };
/** A family's own key: a cheaper model by default (tutor replies are short). */
export const FAMILY_DEFAULT_MODEL = 'claude-sonnet-5-5';

export const DEFAULT_SETTINGS = {
  enabled: true,
  primary: DEFAULT_PROVIDER,
  fallback: NO_PROVIDER,
  monthly_cap_usd: 10, // 0 = the site's AI off, null = no cap
  daily_cap_cloud: 40,
  daily_cap_local: 4000,
  cloud_for: 'plan', // who may use the site's paid (cloud) AI: 'plan' families with an allowance, or 'all'
  basic_concurrency: 2, // Basic-tutor answers worked on at once
  basic_max_wait_s: 20, // longest a kid waits for the Basic tutor before getting the written hint
};

export const DEFAULT_FAMILY = { mode: 'basic', own: NO_PROVIDER, own_cap_usd: 5, home: { base_url: 'http://localhost:11434/v1', model: '' } };

const HISTORY_TURNS = 6; // earlier messages about this challenge sent along
const HISTORY_WINDOW_MS = 3 * 3600 * 1000;
const HOME_TTL_MS = 3 * 60 * 1000; // a prepared home request must come back within this
const SUMMARY_WAIT_MS = 60000;
const KINDS = ['none', 'anthropic', 'openai', 'mock'];

const num = (v, lo, hi, dflt) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : dflt);
const bad = (field) => new Error(`bad_provider: ${field}`);

/** Validate a provider from the admin page; throws Error('bad_provider: …') on a bad value. */
export function cleanProvider(p, fallbackDefault = NO_PROVIDER, { scope = 'k' } = {}) {
  if (!p || typeof p !== 'object') return { ...fallbackDefault };
  const kind = KINDS.includes(p.kind) ? p.kind : 'none';
  if (kind === 'mock' && !mockAllowed()) throw bad('mock');
  if (kind === 'none') return { ...NO_PROVIDER };
  const model = typeof p.model === 'string' ? p.model.trim().slice(0, 100) : '';
  if (!model) throw bad('model');
  // an OpenAI-compatible server is reached by its address (via 'url') or through an SSH tunnel jcode keeps open
  // (via 'ssh', the site's own AI only): then its address is the tunnel's local end
  const via = kind === 'openai' && p.via === 'ssh' && scope === 'k' ? 'ssh' : 'url';
  const ssh = via === 'ssh' ? cleanSsh(p.ssh) : null;
  const base_url = ssh ? tunnelUrl(ssh) : typeof p.base_url === 'string' ? p.base_url.trim().slice(0, 300) : '';
  if (kind === 'openai' && !/^https?:\/\/[^\s]+$/.test(base_url)) throw bad('base_url');
  const key_env = typeof p.key_env === 'string' ? p.key_env.trim() : '';
  if (key_env && !KEY_ENV.test(key_env)) throw bad('key_env');
  // keys of this scope only: never the mail password (m_) or another kind of secret
  const key_ref = typeof p.key_ref === 'string' && REF.test(p.key_ref) && p.key_ref.startsWith(`${scope}_`) ? p.key_ref : '';
  const local = kind === 'openai' && !!p.local;
  // Local models cost nothing.
  const price = (k) => (local ? 0 : num(p[k], 0, 1000, 0));
  const tunnel = kind === 'openai' ? { via, ...(ssh ? { ssh } : {}) } : {};
  return { kind, model, base_url: kind === 'openai' ? base_url : '', ...tunnel, key_env, key_ref, local, price_in: price('price_in'), price_out: price('price_out'), price_cache_read: price('price_cache_read'), price_cache_write: price('price_cache_write') };
}

export function cleanSettings(s = {}) {
  const primary = cleanProvider(s.primary, DEFAULT_PROVIDER);
  const fallback = cleanProvider(s.fallback, NO_PROVIDER);
  // two tunnels can't share the port on jcode's server
  if (primary.via === 'ssh' && fallback.via === 'ssh' && primary.ssh.local_port === fallback.ssh.local_port) throw bad('ssh_local_port');
  return {
    enabled: s.enabled !== false,
    primary,
    fallback,
    monthly_cap_usd: s.monthly_cap_usd === null ? null : num(s.monthly_cap_usd, 0, 100000, DEFAULT_SETTINGS.monthly_cap_usd),
    daily_cap_cloud: Math.round(num(s.daily_cap_cloud, 0, 100000, DEFAULT_SETTINGS.daily_cap_cloud)),
    daily_cap_local: Math.round(num(s.daily_cap_local, 0, 1000000, DEFAULT_SETTINGS.daily_cap_local)),
    cloud_for: s.cloud_for === 'all' ? 'all' : 'plan',
    basic_concurrency: Math.round(num(s.basic_concurrency, 1, 32, DEFAULT_SETTINGS.basic_concurrency)),
    basic_max_wait_s: Math.round(num(s.basic_max_wait_s, 0, 120, DEFAULT_SETTINGS.basic_max_wait_s)),
  };
}

/**
 * Validate a family's settings from the Family page. Their own provider is a cloud service only: no environment
 * variables, no local or private addresses (the server would call them), https only. Throws Error('bad_provider: …').
 */
export function cleanFamily(f = {}) {
  const mode = ['own', 'home'].includes(f.mode) ? f.mode : 'basic';
  let own = { ...NO_PROVIDER };
  if (f.own && typeof f.own === 'object' && f.own.kind && f.own.kind !== 'none') {
    if (!['anthropic', 'openai', ...(mockAllowed() ? ['mock'] : [])].includes(f.own.kind)) throw bad('kind');
    own = cleanProvider({ ...f.own, key_env: '', local: false, via: 'url' }, NO_PROVIDER, { scope: 'f' });
    if (own.kind === 'openai') {
      const problem = publicHostProblem(own.base_url);
      if (problem) throw bad(`base_url_${problem}`);
    }
    if (own.kind === 'anthropic' && CLAUDE_PRICES[own.model]) own = { ...own, ...priced(own.model) };
  }
  const home = { base_url: 'http://localhost:11434/v1', model: '' };
  if (f.home && typeof f.home === 'object') {
    const u = typeof f.home.base_url === 'string' ? f.home.base_url.trim().slice(0, 300) : '';
    if (u && !/^https?:\/\/[^\s]+$/.test(u)) throw bad('home_url');
    home.base_url = u || home.base_url;
    home.model = typeof f.home.model === 'string' ? f.home.model.trim().slice(0, 100) : '';
  }
  if (mode === 'home' && !home.model) throw bad('home_model');
  const own_cap_usd = f.own_cap_usd === null ? null : num(f.own_cap_usd, 0, 10000, DEFAULT_FAMILY.own_cap_usd);
  return { mode, own, own_cap_usd, home };
}

/** Estimated $ for one call. */
export const costOf = (p, u) => (p.local ? 0 : (u.input * p.price_in + u.output * p.price_out + u.cache_read * p.price_cache_read + u.cache_write * p.price_cache_write) / 1e6);

const startOfDay = (ms) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
const startOfMonth = (ms) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  d.setDate(1);
  return d.getTime();
};

/**
 * The Basic tutor's queue: at most `limit()` answers at once. Waiting questions go in order of how much their family
 * has used Basic today (least first), then first come. A question that would wait longer than its limit is turned
 * away ('busy'), so the kid gets the written hint instead of a long wait.
 */
export class FairGate {
  constructor({ limit = () => 2, now = Date.now } = {}) {
    this.limit = limit;
    this.now = now;
    this.running = 0;
    this.waiting = [];
    this.seq = 0;
  }

  get status() {
    return { running: this.running, waiting: this.waiting.length, concurrency: this.limit() };
  }

  /** @returns {Promise<{release: () => void, wait_ms: number}>} rejects with code 'busy' */
  acquire({ used = 0, maxWaitMs = 20000 } = {}) {
    const t0 = this.now();
    if (this.running < this.limit() && !this.waiting.length) {
      this.running++;
      return Promise.resolve({ release: this.releaser(), wait_ms: 0 });
    }
    if (maxWaitMs <= 0) return Promise.reject(Object.assign(new Error('busy'), { code: 'busy' }));
    return new Promise((resolve, reject) => {
      const w = { used, seq: this.seq++, t0 };
      w.go = () => {
        clearTimeout(w.timer);
        this.running++;
        resolve({ release: this.releaser(), wait_ms: this.now() - t0 });
      };
      w.timer = setTimeout(() => {
        this.waiting = this.waiting.filter((x) => x !== w);
        reject(Object.assign(new Error('busy'), { code: 'busy' }));
      }, maxWaitMs);
      w.timer.unref?.();
      this.waiting.push(w);
      this.waiting.sort((a, b) => a.used - b.used || a.seq - b.seq);
    });
  }

  releaser() {
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.running--;
      this.next();
    };
  }

  next() {
    while (this.running < this.limit() && this.waiting.length) this.waiting.shift().go();
  }
}

/**
 * @param {object} o
 * @param {import('../store.js').Store} o.store
 * @param {Record<string,string>} o.solutions challenge id → reference solution (server only)
 * @param {() => number} [o.now]
 * @param {(p: object) => {complete: Function}} [o.providerFor] for tests
 */
export function createTutor({ store, solutions = {}, now = Date.now, providerFor = createProvider, secrets = new Secrets(store.dir), tunnels = null }) {
  useSecrets(secrets);
  const settings = () => cleanSettingsSafe(store.setting('ai', null));
  // the SSH tunnels the site's AI settings ask for: on start, on save, and every 30 s (settings changed by admin.mjs)
  function syncTunnels(s = settings()) {
    if (!tunnels) return;
    const wanted = {};
    for (const slot of ['primary', 'fallback']) if (s.enabled && s[slot].kind === 'openai' && s[slot].via === 'ssh') wanted[slot] = s[slot].ssh;
    tunnels.sync(wanted);
  }
  if (tunnels) {
    syncTunnels();
    setInterval(() => syncTunnels(), 30000).unref();
  }
  const tunnelOf = (p) => {
    if (!tunnels || p.via !== 'ssh') return null;
    const s = settings();
    const slot = ['primary', 'fallback'].find((k) => s[k].via === 'ssh' && JSON.stringify(s[k].ssh) === JSON.stringify(p.ssh));
    return slot ? tunnels.status(slot) : null;
  };
  const gate = new FairGate({ limit: () => settings().basic_concurrency, now });
  const homePending = new Map(); // token → {learner_id, q, c, locale, turn, merged, system, created, round}

  function cleanSettingsSafe(raw) {
    try {
      return cleanSettings(raw || DEFAULT_SETTINGS);
    } catch {
      return cleanSettings(DEFAULT_SETTINGS); // a setting that no longer validates (e.g. mock outside tests)
    }
  }
  function familySettings(familyId) {
    const r = store.familyAi(familyId);
    let f;
    try {
      f = cleanFamily(r.settings);
    } catch {
      f = { ...DEFAULT_FAMILY };
    }
    return { ...f, plan_monthly: r.plan_monthly };
  }

  const siteOn = (s) => s.enabled && s.monthly_cap_usd !== 0;
  const overBudget = (s, spent) => s.monthly_cap_usd != null && spent >= s.monthly_cap_usd;

  /** Plan questions left this month for a family (Infinity: no limit). */
  function planLeft(s, fam) {
    if (fam.plan_monthly === -1) return Infinity;
    if (s.cloud_for === 'all') return fam.plan_monthly === 0 ? 0 : Infinity; // 0: this family doesn't use it
    if (!fam.plan_monthly || fam.plan_monthly < 0) return 0;
    return Math.max(0, fam.plan_monthly - store.familyPlanCount(fam.id, startOfMonth(now())));
  }

  /** Whose AI may answer this learner, in order (home is the browser's, so not here). */
  function chainFor(learner, s = settings(), fam = { id: learner.family_id, ...familySettings(learner.family_id) }) {
    const list = [];
    if (fam.mode === 'own' && usable(fam.own)) list.push({ ...fam.own, local: false, public_only: true, tier: 'own', slot: 'own' });
    if (siteOn(s)) {
      [s.primary, s.fallback].forEach((p, i) => {
        if (!usable(p)) return;
        list.push({ ...p, tier: p.local ? 'basic' : 'plan', slot: i ? 'fallback' : 'primary' });
      });
    }
    return list;
  }

  /** How many more answers provider p may give this kid today (and why not, when 0). */
  function room(s, p, used, learner, fam) {
    const personal = learner.ai_daily_cap == null ? Infinity : learner.ai_daily_cap - used.local - used.cloud - used.own - used.home;
    if (personal <= 0) return { n: 0, why: 'daily_limit' };
    if (p.tier === 'own') {
      if (fam.own_cap_usd != null && store.familyOwnCost(fam.id, startOfMonth(now())) >= fam.own_cap_usd) return { n: 0, why: 'own_budget' };
      return { n: personal };
    }
    if (p.tier === 'plan') {
      if (overBudget(s, store.aiCost(startOfMonth(now())))) return { n: 0, why: 'budget' };
      const plan = planLeft(s, fam);
      if (plan <= 0) return { n: 0, why: 'no_plan' };
      const n = Math.min(personal, s.daily_cap_cloud - used.cloud, plan);
      return n > 0 ? { n } : { n: 0, why: 'daily_limit' };
    }
    const n = Math.min(personal, s.daily_cap_local - used.local);
    return n > 0 ? { n } : { n: 0, why: 'daily_limit' };
  }

  /** What the site's own AI can do right now, for the admin page. */
  function siteStatus(s = settings()) {
    const spent = store.aiCost(startOfMonth(now()));
    const providers = [s.primary, s.fallback].map((p, i) => ({ ...p, slot: i ? 'fallback' : 'primary' })).filter(usable);
    return {
      available: siteOn(s) && providers.length > 0,
      spent_usd: spent,
      cap_usd: s.monthly_cap_usd,
      warn: s.monthly_cap_usd ? spent >= 0.8 * s.monthly_cap_usd : false,
      providers: providers.map((p) => p.slot),
      basic: siteOn(s) && providers.some((p) => p.local),
      cloud: siteOn(s) && providers.some((p) => !p.local),
      gate: gate.status,
    };
  }

  /** The limits that apply to one kid today: who would answer next and how many are left. */
  function kidStatus(learner, s = settings()) {
    if (!learner.ai_enabled) return { available: false, reason: 'off_for_kid' };
    if (!s.enabled) return { available: false, reason: 'off' };
    const fam = { id: learner.family_id, ...familySettings(learner.family_id) };
    const used = store.tutorCount(learner.id, startOfDay(now()));
    const home = fam.mode === 'home' ? { base_url: fam.home.base_url, model: fam.home.model } : null;
    const chain = chainFor(learner, s, fam);
    let why = null;
    for (const p of chain) {
      const r = room(s, p, used, learner, fam);
      if (r.n > 0) return { available: true, remaining: r.n, local: p.local, tier: p.tier, home };
      why = why === 'budget' ? why : r.why;
    }
    if (home) {
      const personal = learner.ai_daily_cap == null ? Infinity : learner.ai_daily_cap - used.local - used.cloud - used.own - used.home;
      if (personal > 0) return { available: true, remaining: personal, local: true, tier: 'home', home };
      return { available: false, reason: 'daily_limit' };
    }
    if (!chain.length) return { available: false, reason: 'off' };
    return { available: false, reason: why === 'budget' || why === 'own_budget' || why === 'no_plan' ? 'budget' : 'daily_limit' };
  }

  /** The request for one question: system prompt, earlier turns, this turn. withSolution false for the browser. */
  function build(learner, q, { withSolution = true, logged = true } = {}) {
    const content = store.content;
    const c = content.challenges[q.challenge_id];
    const locale = q.locale === 'zh' ? 'zh' : 'en';
    const solution = pick(solutions[c.id], locale);
    const states = store.kpStates(learner.id);
    const levels = [...new Set([c.kp, ...(c.also || [])])].map((kp) => ({ kp, title: findKpTitle(content, kp), level: states[kp]?.level || 'new' }));
    const coaching = (q.tags || []).map((tag) => content.misconceptions[tag]?.coach?.en).filter(Boolean);
    const hintsShown = c.hints.slice(0, q.hints_seen).map((h) => h.en);
    const turn = userTurn({
      challenge: withSolution ? c : { ...c, explain: undefined },
      solution: withSolution ? solution : '',
      locale,
      attempt: { code: q.code, choice: q.choice, result: q.result },
      coaching,
      levels,
      hintsShown,
      question: q.question,
    });
    // earlier turns about this challenge (when the latest kid message was just logged, leave it out)
    let thread = store.tutorThread(learner.id, c.id, now() - HISTORY_WINDOW_MS, HISTORY_TURNS + 1);
    if (logged) thread = thread.slice(0, -1);
    else thread = thread.slice(-HISTORY_TURNS);
    const history = thread.filter((m) => m.source !== 'blocked').map((m) => ({ role: m.role === 'kid' ? 'user' : 'assistant', content: m.content }));
    while (history.length && history[0].role !== 'user') history.shift();
    const merged = [];
    for (const m of history) {
      if (merged.length && merged.at(-1).role === m.role) merged.at(-1).content += `\n${m.content}`;
      else merged.push({ ...m });
    }
    if (merged.length && merged.at(-1).role === 'user') merged.pop(); // a question that got no reply
    return { c, locale, solution, turn, merged, system: systemPrompt(locale) };
  }

  const hintFor = (c, q, locale) => {
    const i = Math.min(q.hints_seen, c.hints.length - 1);
    const h = c.hints[i];
    return { text: h?.[locale] ?? h?.en ?? '', i };
  };

  /**
   * Answer one question.
   * @param {object} learner users row
   * @param {object} q {challenge_id, question, code, choice, result, tags, hints_seen, locale}
   * @returns {{reply: string, source: 'ai'|'hint'|'none', reason?: string, hint_index?: number, remaining?: number, tier?: string}}
   */
  async function ask(learner, q) {
    const c0 = store.content.challenges[q.challenge_id];
    const locale = q.locale === 'zh' ? 'zh' : 'en';
    const s = settings();
    const t0 = now();
    const log = (m) => store.addTutorMessage({ learner_id: learner.id, challenge_id: c0.id, ...m });

    log({ role: 'kid', content: q.question, source: 'kid' });

    const fallbackToHint = (reason, extra = {}) => {
      const h = hintFor(c0, q, locale);
      log({ role: 'coach', content: h.text, source: 'hint', guard: { reason, ...extra }, latency_ms: now() - t0 });
      return { reply: h.text, source: 'hint', reason, hint_index: h.i };
    };

    const status = kidStatus(learner, s);
    if (!status.available) return fallbackToHint(status.reason);

    const fam = { id: learner.family_id, ...familySettings(learner.family_id) };
    const { c, solution, turn, merged, system } = build(learner, q);
    const errors = [];
    let busy = false;

    for (const p of chainFor(learner, s, fam)) {
      const used = store.tutorCount(learner.id, startOfDay(now()));
      const r = room(s, p, used, learner, fam);
      if (r.n <= 0) {
        errors.push(`${p.slot}:${r.why}`);
        continue;
      }
      let slot = null;
      if (p.tier === 'basic') {
        try {
          slot = await gate.acquire({ used: store.familyBasicCount(fam.id, startOfDay(now())), maxWaitMs: s.basic_max_wait_s * 1000 });
        } catch {
          busy = true;
          errors.push(`${p.slot}:busy`);
          continue;
        }
      }
      const usage = { input: 0, output: 0, cache_read: 0, cache_write: 0 };
      let model = p.model;
      const guardCtx = { locale, solution, starter: pick(c.starter, locale), code: q.code || '', local: p.local };
      try {
        const provider = providerFor(p);
        let messages = [...merged, { role: 'user', content: turn }];
        let reply = null;
        let problems = [];
        for (let round = 0; round < 2; round++) {
          const res = await provider.complete({ system, messages });
          for (const k of Object.keys(usage)) usage[k] += res.usage[k] || 0;
          model = res.model || model;
          const g = checkReply(res.text, guardCtx);
          if (g.ok) {
            reply = res.text;
            break;
          }
          problems = [...problems, ...g.problems];
          messages = [...merged, { role: 'user', content: `${turn}\n${STRICTER[locale].replace('{problems}', g.problems.join(', '))}` }];
        }
        const cost = costOf(p, usage);
        const row = {
          provider: p.kind,
          model,
          local: p.local,
          tier: p.tier,
          wait_ms: slot ? slot.wait_ms : null,
          input_tokens: usage.input,
          output_tokens: usage.output,
          cache_read: usage.cache_read,
          cache_write: usage.cache_write,
          cost_usd: cost,
          latency_ms: now() - t0,
        };
        if (reply) {
          log({ role: 'coach', content: reply, source: 'ai', guard: problems.length ? { retried: problems } : null, ...row });
          const after = kidStatus(learner, s);
          return { reply, source: 'ai', tier: p.tier, remaining: after.available ? after.remaining : 0 };
        }
        // Both tries failed the checks: the cost is real, the reply is not shown.
        log({ role: 'coach', content: '(reply withheld by the safety check)', source: 'blocked', guard: { problems }, ...row });
        return fallbackToHint('guard', { problems });
      } catch (e) {
        errors.push(`${p.slot}:${e.code || 'error'}`);
      } finally {
        slot?.release();
      }
    }
    return fallbackToHint(busy ? 'busy' : 'unavailable', { errors });
  }

  /**
   * A question for the family's home AI: the request the kid's browser sends to it (no reference solution, no answer
   * explanation, since the browser shows them to anyone who looks). Returns null when the family has no home AI.
   */
  function prepareHome(learner, q) {
    const s = settings();
    const fam = familySettings(learner.family_id);
    if (fam.mode !== 'home' || !learner.ai_enabled || !s.enabled) return null;
    const used = store.tutorCount(learner.id, startOfDay(now()));
    const personal = learner.ai_daily_cap == null ? Infinity : learner.ai_daily_cap - used.local - used.cloud - used.own - used.home;
    if (personal <= 0) return null;
    for (const [k, v] of homePending) if (v.learner_id === learner.id || now() - v.created > HOME_TTL_MS) homePending.delete(k);
    const b = build(learner, q, { withSolution: false, logged: false });
    const token = crypto.randomBytes(16).toString('base64url');
    homePending.set(token, { learner_id: learner.id, q, ...b, created: now(), round: 0 });
    return { token, base_url: fam.home.base_url, model: fam.home.model, system: b.system, messages: [...b.merged, { role: 'user', content: b.turn }] };
  }

  /**
   * The home AI's reply, from the browser. Checked like any reply (with the reference solution, which the server has):
   * {reply, source: 'ai'} when it passes; {retry: {system, messages}} once with a stricter instruction; then a hint.
   */
  function finishHome(learner, token, r = {}) {
    const pend = homePending.get(token);
    if (!pend || pend.learner_id !== learner.id || now() - pend.created > HOME_TTL_MS) return null;
    const { c, q, locale, solution, turn, merged, system } = pend;
    const text = cleanReply(typeof r.text === 'string' ? r.text.slice(0, 4000) : ''); // e.g. a reasoning model's <think> part
    const g = checkReply(text, { locale, solution, starter: pick(c.starter, locale), code: q.code || '', local: true });
    const log = (m) => store.addTutorMessage({ learner_id: learner.id, challenge_id: c.id, ...m });
    const row = {
      provider: 'openai',
      model: String(r.model || '').slice(0, 100) || 'home',
      local: true,
      tier: 'home',
      input_tokens: int(r.input_tokens),
      output_tokens: int(r.output_tokens),
      cost_usd: 0,
      latency_ms: int(r.latency_ms),
    };
    if (g.ok) {
      homePending.delete(token);
      log({ role: 'kid', content: q.question, source: 'kid' });
      log({ role: 'coach', content: text, source: 'ai', guard: pend.round ? { retried: pend.problems } : null, ...row });
      const after = kidStatus(learner);
      return { reply: text, source: 'ai', tier: 'home', remaining: after.available ? after.remaining : 0 };
    }
    if (pend.round === 0) {
      pend.round = 1;
      pend.problems = g.problems;
      return { retry: { system, messages: [...merged, { role: 'user', content: `${turn}\n${STRICTER[locale].replace('{problems}', g.problems.join(', '))}` }] } };
    }
    homePending.delete(token);
    log({ role: 'kid', content: q.question, source: 'kid' });
    log({ role: 'coach', content: '(reply withheld by the safety check)', source: 'blocked', guard: { problems: [...pend.problems, ...g.problems] }, ...row });
    const h = hintFor(c, q, locale);
    log({ role: 'coach', content: h.text, source: 'hint', guard: { reason: 'guard' } });
    return { reply: h.text, source: 'hint', reason: 'guard', hint_index: h.i };
  }

  /** A full users row (the family's kid lists carry fewer columns). */
  const full = (l) => (l && l.family_id !== undefined && 'ai_daily_cap' in l ? l : store.user(l.id));

  /** Can a weekly-summary paragraph be written for this kid's family (by anyone's AI)? */
  function summaryAvailable(kid) {
    const learner = full(kid);
    const s = settings();
    if (!s.enabled) return false;
    return chainFor(learner, s).length > 0;
  }

  /**
   * The AI paragraph of a parent's weekly summary. Facts only (titles and mistakes in the parent's language, never the
   * child's name). Goes down the same list as Coach (the family's own key, the site plan, the Basic tutor), with the
   * monthly $ limits but not the kids' daily question limits.
   * @returns {{text, model, local}} or throws an Error with .code 'off' | 'budget' | 'unavailable' | 'guard'
   */
  async function summarize(kid, week, locale) {
    const learner = full(kid);
    const s = settings();
    const fail = (code) => Object.assign(new Error(code), { code });
    if (!s.enabled) throw fail('off');
    const fam = { id: learner.family_id, ...familySettings(learner.family_id) };
    const chain = chainFor(learner, s, fam);
    if (!chain.length) throw fail('off');
    const content = store.content;
    const title = (kp) => pick(findKp(content, kp)?.title, locale) || kp;
    const facts = {
      week: `${week.week.start} – ${week.week.end}`,
      days_practiced: week.days,
      minutes_about: week.minutes,
      challenges_tried: week.attempts,
      solved: week.solved,
      solved_first_try: week.first_try,
      new_challenges_solved: week.new_solved,
      previous_week: week.previous,
      skills_moved_up: week.level_ups.map((m) => ({ skill: title(m.kp), from: m.from, to: m.to })),
      skills_moved_down: week.drops.map((m) => ({ skill: title(m.kp), from: m.from, to: m.to })),
      reviews: week.reviews,
      repeated_mistakes: week.mistakes.map((m) => ({ times: m.n, what_it_means: pick(content.misconceptions[m.tag]?.coach, locale) })),
      coach_questions_asked: week.coach_questions,
      reviews_due_now: week.due_reviews.map((r) => title(r.kp)),
      skills_to_work_on: week.focus.map((f) => title(f.kp)),
      levels_explained: 'new < attempted < familiar < proficient < mastered',
    };
    const system = summarySystem(locale);
    const errors = [];
    let budget = false;
    for (const p of chain) {
      if (p.tier === 'own' && fam.own_cap_usd != null && store.familyOwnCost(fam.id, startOfMonth(now())) >= fam.own_cap_usd) {
        budget = true;
        continue;
      }
      if (p.tier === 'plan' && (overBudget(s, store.aiCost(startOfMonth(now()))) || planLeft(s, fam) <= 0)) {
        budget = true;
        continue;
      }
      let slot = null;
      if (p.tier === 'basic') {
        try {
          slot = await gate.acquire({ used: Infinity, maxWaitMs: SUMMARY_WAIT_MS }); // kids' questions go first
        } catch {
          errors.push(`${p.slot}:busy`);
          continue;
        }
      }
      const t0 = now();
      const usage = { input: 0, output: 0, cache_read: 0, cache_write: 0 };
      try {
        const provider = providerFor(p);
        let r = null;
        let text = null;
        for (let round = 0; round < 2 && !text; round++) {
          const extra = round ? (locale === 'zh' ? '\n只写 4 到 6 句简体中文的纯文字。' : '\nPlain English prose only, 4 to 6 sentences.') : '';
          r = await provider.complete({ system, messages: [{ role: 'user', content: summaryTurn(facts) + extra }] });
          for (const k of Object.keys(usage)) usage[k] += r.usage?.[k] || 0;
          const clean = String(r.text || '')
            .replace(/<think>[\s\S]*?<\/think>/gi, '')
            .trim();
          if (checkSummary(clean, locale).ok) text = clean;
        }
        const row = { provider: p.kind, model: r?.model || p.model, local: p.local, tier: p.tier, input_tokens: usage.input, output_tokens: usage.output, cost_usd: costOf(p, usage), latency_ms: now() - t0 };
        if (!text) {
          store.addSummary({ learner_id: learner.id, week_start: week.week.start, locale, text: '', ...row }); // the cost is real
          throw fail('guard');
        }
        store.addSummary({ learner_id: learner.id, week_start: week.week.start, locale, text, ...row });
        return { text, model: row.model, local: p.local };
      } catch (e) {
        if (e.code === 'guard') throw e;
        errors.push(`${p.slot}:${e.code || 'error'}`);
      } finally {
        slot?.release();
      }
    }
    throw fail(budget && !errors.length ? 'budget' : 'unavailable');
  }

  const showProvider = (p) => ({ ...p, key_set: !!keyFor(p), key_source: keySource(p), key_hint: hint(keyFor(p)), ...(p.via === 'ssh' ? { tunnel: tunnelOf(p), host_trusted: !!tunnels?.trusted(p.ssh.host, p.ssh.port) } : {}) });

  /** A family's AI settings for its parents: never the key itself, only whether one is saved and its last 4. */
  function familyView(familyId) {
    const s = settings();
    const fam = familySettings(familyId);
    const month = startOfMonth(now());
    const site = siteStatus(s);
    const usage = store.familyAiUsage(month).find((r) => r.family_id === familyId) || {};
    const plan = fam.plan_monthly == null && s.cloud_for !== 'all' ? null : { monthly: s.cloud_for === 'all' ? -1 : fam.plan_monthly, used: store.familyPlanCount(familyId, month) };
    return {
      mode: fam.mode,
      own: showProvider(fam.own),
      own_cap_usd: fam.own_cap_usd,
      own_spent_usd: store.familyOwnCost(familyId, month),
      home: fam.home,
      plan: plan && site.cloud ? plan : null,
      usage: { own: usage.own || 0, home: usage.home || 0, plan: usage.plan || 0, basic: usage.basic || 0, busy: usage.busy || 0 },
      site: { enabled: s.enabled, basic: site.basic, cloud: site.cloud, cloud_for: s.cloud_for },
      prices: CLAUDE_PRICES,
      default_model: FAMILY_DEFAULT_MODEL,
    };
  }

  return {
    settings,
    siteStatus,
    kidStatus,
    summaryAvailable,
    ask,
    prepareHome,
    finishHome,
    summarize,
    gate,
    familySettings,
    familyView,
    /** Save a family's settings. A key pasted for their own provider (own.api_key) goes to the secrets file. */
    saveFamily(familyId, raw = {}) {
      const input = { ...raw, own: raw.own && typeof raw.own === 'object' ? { ...raw.own } : raw.own };
      if (input.own && typeof input.own === 'object') {
        const typed = typeof input.own.api_key === 'string' ? input.own.api_key.trim() : '';
        const prev = familySettings(familyId).own;
        // keep the saved key unless a new one is typed or it was removed (key_ref cleared on the page)
        input.own = { ...input.own, api_key: undefined, key_ref: input.own.key_ref === '' ? '' : prev.key_ref };
        if (typed) {
          cleanFamily(input); // check the rest first, so a key typed with a bad address isn't stored
          input.own.key_ref = secrets.add(typed, 'f');
        }
      }
      const f = cleanFamily(input);
      store.setFamilyAiSettings(familyId, f);
      secrets.keepOnly(store.familyKeyRefs(), 'f');
      return familyView(familyId);
    },
    /** Try a family's own provider as typed (a pasted key is used for the test but not saved). */
    testFamily: async (familyId, raw) => {
      const typed = typeof raw?.api_key === 'string' ? raw.api_key.trim() : '';
      const f = cleanFamily({ mode: 'own', own: { ...raw, key_ref: typed ? '' : familySettings(familyId).own.key_ref } });
      return testProvider({ ...f.own, public_only: true, api_key: typed || undefined });
    },
    setPlan(familyId, planMonthly) {
      const n = planMonthly === null || planMonthly === '' || planMonthly === undefined ? null : Math.round(Number(planMonthly));
      if (n !== null && !(Number.isFinite(n) && (n === -1 || (n >= 0 && n <= 1000000)))) throw Object.assign(new Error('bad_plan'), { code: 'bad_plan' });
      store.setFamilyPlan(familyId, n);
    },
    /** Admin view of the settings: key values never leave the server, only whether they are set. */
    publicSettings(s = settings()) {
      return { ...s, primary: showProvider(s.primary), fallback: showProvider(s.fallback), mock_available: mockAllowed(), prices: CLAUDE_PRICES, ssh_key: tunnels?.publicKey() || null, ssh_available: !!tunnels };
    },
    /** Save settings. A key pasted for a provider (api_key) is stored in the secrets file, never in the settings. */
    save(raw) {
      const input = { ...raw };
      for (const slot of ['primary', 'fallback']) {
        const p = input[slot];
        if (!p || typeof p !== 'object') continue;
        const typed = typeof p.api_key === 'string' ? p.api_key.trim() : '';
        input[slot] = { ...p, api_key: undefined, key_ref: typed ? secrets.add(typed) : p.key_ref };
      }
      const s = cleanSettings(input);
      store.setSetting('ai', s);
      secrets.keepOnly([s.primary.key_ref, s.fallback.key_ref]);
      syncTunnels(s);
      return s;
    },
    /** Try a provider as typed on the page (a pasted key is used for the test but not saved). */
    test: async (p) => {
      const typed = typeof p?.api_key === 'string' ? p.api_key : undefined;
      const c = cleanProvider(p);
      if (c.via === 'ssh') {
        // only a saved tunnel runs: say why it can't answer instead of "connection refused"
        const st = tunnelOf(c);
        if (!st) return { ok: false, error: 'tunnel_unsaved', latency_ms: 0 };
        if (st.state !== 'up') return { ok: false, error: `tunnel_${st.state}`, detail: st.error || '', latency_ms: 0 };
      }
      return testProvider({ ...c, api_key: typed });
    },
    tunnels,
    usage() {
      const since = startOfMonth(now());
      const s = settings();
      const families = store.familyAiUsage(since).map((r) => {
        let mode = 'basic';
        try {
          mode = cleanFamily(r.settings).mode;
        } catch {
          /* settings that no longer validate count as Basic */
        }
        return {
          family_id: r.family_id,
          name: r.name,
          mode,
          plan_monthly: r.plan_monthly,
          plan_used: r.plan,
          own: r.own,
          home: r.home,
          plan: r.plan,
          basic: r.basic,
          site_cloud: r.site_cloud,
          busy: r.busy,
          site_cost_usd: r.site_cost_usd,
          avg_wait_ms: r.avg_wait_ms,
        };
      });
      return { ...siteStatus(s), month_start: since, ...store.aiUsage(since), families };
    },
  };
}

const int = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.round(Number(v)) : null);
const pick = (v, locale) => (v && typeof v === 'object' ? (v[locale] ?? v.en ?? '') : (v ?? ''));
function findKp(content, kp) {
  for (const u of content.units || []) for (const k of u.kps) if (k.id === kp) return k;
  return null;
}
function findKpTitle(content, kp) {
  for (const u of content.units || []) for (const k of u.kps) if (k.id === kp) return k.title?.en;
  return kp;
}
