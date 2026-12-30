// The AI tutor ("Coach"): settings, budgets, the provider chain, guardrails, and the fall back to authored hints.
//
// One question goes: kid switched off by a parent? → AI off for the site? → for each provider (primary, then fallback):
// skip it if the site's monthly $ cap is used up (cloud only) or the kid's daily limit for that kind of provider is
// reached; call it; check the reply (guard.js), and if it fails, ask once more with a stricter instruction. If no
// provider gives a reply that passes, the kid gets the next authored hint instead. Every question and reply is logged
// (tutor_messages) with the model, tokens and estimated cost, and parents can read them.
import { createProvider, usable, keyFor, keySource, mockAllowed, KEY_ENV, testProvider, useSecrets } from './providers.js';
import { Secrets, REF, hint } from './secrets.js';
import { checkReply } from './guard.js';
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

export const DEFAULT_SETTINGS = {
  enabled: true,
  primary: DEFAULT_PROVIDER,
  fallback: NO_PROVIDER,
  monthly_cap_usd: 10, // 0 = AI off, null = no cap
  daily_cap_cloud: 40,
  daily_cap_local: 4000,
};

const HISTORY_TURNS = 6; // earlier messages about this challenge sent along
const HISTORY_WINDOW_MS = 3 * 3600 * 1000;
const KINDS = ['none', 'anthropic', 'openai', 'mock'];

const num = (v, lo, hi, dflt) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : dflt);

/** Validate a provider from the admin page; throws Error('bad_provider: …') on a bad value. */
export function cleanProvider(p, fallbackDefault = NO_PROVIDER) {
  if (!p || typeof p !== 'object') return { ...fallbackDefault };
  const kind = KINDS.includes(p.kind) ? p.kind : 'none';
  if (kind === 'mock' && !mockAllowed()) throw new Error('bad_provider: mock');
  if (kind === 'none') return { ...NO_PROVIDER };
  const model = typeof p.model === 'string' ? p.model.trim().slice(0, 100) : '';
  if (!model) throw new Error('bad_provider: model');
  const base_url = typeof p.base_url === 'string' ? p.base_url.trim().slice(0, 300) : '';
  if (kind === 'openai' && !/^https?:\/\/[^\s]+$/.test(base_url)) throw new Error('bad_provider: base_url');
  const key_env = typeof p.key_env === 'string' ? p.key_env.trim() : '';
  if (key_env && !KEY_ENV.test(key_env)) throw new Error('bad_provider: key_env');
  const key_ref = typeof p.key_ref === 'string' && REF.test(p.key_ref) && p.key_ref.startsWith('k_') ? p.key_ref : ''; // AI keys only, never the mail password (m_)
  const local = kind === 'openai' && !!p.local;
  // Local models cost nothing.
  const price = (k) => (local ? 0 : num(p[k], 0, 1000, 0));
  return { kind, model, base_url: kind === 'openai' ? base_url : '', key_env, key_ref, local, price_in: price('price_in'), price_out: price('price_out'), price_cache_read: price('price_cache_read'), price_cache_write: price('price_cache_write') };
}

export function cleanSettings(s = {}) {
  return {
    enabled: s.enabled !== false,
    primary: cleanProvider(s.primary, DEFAULT_PROVIDER),
    fallback: cleanProvider(s.fallback, NO_PROVIDER),
    monthly_cap_usd: s.monthly_cap_usd === null ? null : num(s.monthly_cap_usd, 0, 100000, DEFAULT_SETTINGS.monthly_cap_usd),
    daily_cap_cloud: Math.round(num(s.daily_cap_cloud, 0, 100000, DEFAULT_SETTINGS.daily_cap_cloud)),
    daily_cap_local: Math.round(num(s.daily_cap_local, 0, 1000000, DEFAULT_SETTINGS.daily_cap_local)),
  };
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
 * @param {object} o
 * @param {import('../store.js').Store} o.store
 * @param {Record<string,string>} o.solutions challenge id → reference solution (server only)
 * @param {() => number} [o.now]
 * @param {(p: object) => {complete: Function}} [o.providerFor] for tests
 */
export function createTutor({ store, solutions = {}, now = Date.now, providerFor = createProvider, secrets = new Secrets(store.dir) }) {
  useSecrets(secrets);
  const settings = () => cleanSettingsSafe(store.setting('ai', null));

  function cleanSettingsSafe(raw) {
    try {
      return cleanSettings(raw || DEFAULT_SETTINGS);
    } catch {
      return cleanSettings(DEFAULT_SETTINGS); // a setting that no longer validates (e.g. mock outside tests)
    }
  }

  /** Messages left today on provider p: its own daily cap and the kid's personal cap (a parent's, across all providers). */
  const left = (s, p, used, learner) => {
    const kind = p.local ? used.local : used.cloud;
    const own = (p.local ? s.daily_cap_local : s.daily_cap_cloud) - kind;
    const personal = learner.ai_daily_cap == null ? Infinity : learner.ai_daily_cap - used.local - used.cloud;
    return Math.max(0, Math.min(own, personal));
  };
  const overBudget = (s, p, spent) => !p.local && s.monthly_cap_usd != null && spent >= s.monthly_cap_usd;

  const chain = (s) => [s.primary, s.fallback].map((p, i) => ({ ...p, slot: i ? 'fallback' : 'primary' })).filter(usable);

  /** What the site can do right now, for the admin page and the kid's Coach button. */
  function siteStatus(s = settings()) {
    const spent = store.aiCost(startOfMonth(now()));
    const providers = chain(s);
    return {
      available: s.enabled && s.monthly_cap_usd !== 0 && providers.length > 0,
      spent_usd: spent,
      cap_usd: s.monthly_cap_usd,
      warn: s.monthly_cap_usd ? spent >= 0.8 * s.monthly_cap_usd : false,
      providers: providers.map((p) => p.slot),
    };
  }

  /** The limits that apply to one kid today: {remaining, cap} for the provider that would answer next. */
  function kidStatus(learner, s = settings()) {
    const site = siteStatus(s);
    if (!learner.ai_enabled) return { available: false, reason: 'off_for_kid' };
    if (!site.available) return { available: false, reason: 'off' };
    const used = store.tutorCount(learner.id, startOfDay(now()));
    let budget = false;
    for (const p of chain(s)) {
      if (overBudget(s, p, site.spent_usd)) {
        budget = true;
        continue;
      }
      const n = left(s, p, used, learner);
      if (n > 0) return { available: true, remaining: n, local: p.local };
    }
    return { available: false, reason: budget ? 'budget' : 'daily_limit' };
  }

  /**
   * Answer one question.
   * @param {object} learner users row
   * @param {object} q {challenge_id, question, code, choice, result, tags, hints_seen, locale}
   * @returns {{reply: string, source: 'ai'|'hint'|'none', reason?: string, hint_index?: number, remaining?: number}}
   */
  async function ask(learner, q) {
    const content = store.content;
    const c = content.challenges[q.challenge_id];
    const locale = q.locale === 'zh' ? 'zh' : 'en';
    const s = settings();
    const t0 = now();
    const log = (m) => store.addTutorMessage({ learner_id: learner.id, challenge_id: c.id, ...m });

    log({ role: 'kid', content: q.question, source: 'kid' });

    const fallbackToHint = (reason, extra = {}) => {
      const i = Math.min(q.hints_seen, c.hints.length - 1);
      const hint = c.hints[i];
      const text = hint?.[locale] ?? hint?.en ?? '';
      log({ role: 'coach', content: text, source: 'hint', guard: { reason, ...extra }, latency_ms: now() - t0 });
      return { reply: text, source: 'hint', reason, hint_index: i };
    };

    const status = kidStatus(learner, s);
    if (!status.available) return fallbackToHint(status.reason);

    const solution = pick(solutions[c.id], locale);
    const states = store.kpStates(learner.id);
    const levels = [...new Set([c.kp, ...(c.also || [])])].map((kp) => ({
      kp,
      title: findKpTitle(content, kp),
      level: states[kp]?.level || 'new',
    }));
    const coaching = (q.tags || []).map((tag) => content.misconceptions[tag]?.coach?.en).filter(Boolean);
    const hintsShown = c.hints.slice(0, q.hints_seen).map((h) => h.en);
    const turn = userTurn({ challenge: c, solution, locale, attempt: { code: q.code, choice: q.choice, result: q.result }, coaching, levels, hintsShown, question: q.question });

    // earlier turns about this challenge (the latest kid message is the one just logged, so leave it out)
    const thread = store.tutorThread(learner.id, c.id, now() - HISTORY_WINDOW_MS, HISTORY_TURNS + 1).slice(0, -1);
    const history = thread.filter((m) => m.source !== 'blocked').map((m) => ({ role: m.role === 'kid' ? 'user' : 'assistant', content: m.content }));
    while (history.length && history[0].role !== 'user') history.shift();
    const merged = [];
    for (const m of history) {
      if (merged.length && merged.at(-1).role === m.role) merged.at(-1).content += `\n${m.content}`;
      else merged.push({ ...m });
    }
    if (merged.length && merged.at(-1).role === 'user') merged.pop(); // a question that got no reply

    const system = systemPrompt(locale);
    const errors = [];
    const spent = store.aiCost(startOfMonth(now()));
    const used = store.tutorCount(learner.id, startOfDay(now()));

    for (const p of chain(s)) {
      if (overBudget(s, p, spent)) {
        errors.push(`${p.slot}:budget`);
        continue;
      }
      if (left(s, p, used, learner) <= 0) {
        errors.push(`${p.slot}:daily_limit`);
        continue;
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
          const r = await provider.complete({ system, messages });
          for (const k of Object.keys(usage)) usage[k] += r.usage[k] || 0;
          model = r.model || model;
          const g = checkReply(r.text, guardCtx);
          if (g.ok) {
            reply = r.text;
            break;
          }
          problems = [...problems, ...g.problems];
          messages = [...merged, { role: 'user', content: `${turn}\n${STRICTER[locale].replace('{problems}', g.problems.join(', '))}` }];
        }
        const cost = costOf(p, usage);
        const row = { provider: p.kind, model, local: p.local, input_tokens: usage.input, output_tokens: usage.output, cache_read: usage.cache_read, cache_write: usage.cache_write, cost_usd: cost, latency_ms: now() - t0 };
        if (reply) {
          log({ role: 'coach', content: reply, source: 'ai', guard: problems.length ? { retried: problems } : null, ...row });
          const after = kidStatus(learner, s);
          return { reply, source: 'ai', remaining: after.available ? after.remaining : 0 };
        }
        // Both tries failed the checks: the cost is real, the reply is not shown.
        log({ role: 'coach', content: '(reply withheld by the safety check)', source: 'blocked', guard: { problems }, ...row });
        return fallbackToHint('guard', { problems });
      } catch (e) {
        errors.push(`${p.slot}:${e.code || 'error'}`);
      }
    }
    return fallbackToHint('unavailable', { errors });
  }

  /**
   * The AI paragraph of a parent's weekly summary. Facts only (titles and mistakes in the parent's language, never the
   * child's name). Uses the same providers and monthly budget as Coach, not the kid's daily question limits.
   * @returns {{text, model, local}} or throws an Error with .code 'off' | 'budget' | 'unavailable' | 'guard'
   */
  async function summarize(learner, week, locale) {
    const s = settings();
    const site = siteStatus(s);
    const fail = (code) => Object.assign(new Error(code), { code });
    if (!site.available) throw fail('off');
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
    const spent = store.aiCost(startOfMonth(now()));
    const errors = [];
    let budget = false;
    for (const p of chain(s)) {
      if (overBudget(s, p, spent)) {
        budget = true;
        continue;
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
          const clean = String(r.text || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
          if (checkSummary(clean, locale).ok) text = clean;
        }
        const row = { provider: p.kind, model: r?.model || p.model, local: p.local, input_tokens: usage.input, output_tokens: usage.output, cost_usd: costOf(p, usage), latency_ms: now() - t0 };
        if (!text) {
          store.addSummary({ learner_id: learner.id, week_start: week.week.start, locale, text: '', ...row }); // the cost is real
          throw fail('guard');
        }
        store.addSummary({ learner_id: learner.id, week_start: week.week.start, locale, text, ...row });
        return { text, model: row.model, local: p.local };
      } catch (e) {
        if (e.code === 'guard') throw e;
        errors.push(`${p.slot}:${e.code || 'error'}`);
      }
    }
    throw fail(budget && !errors.length ? 'budget' : 'unavailable');
  }

  return {
    settings,
    siteStatus,
    kidStatus,
    ask,
    summarize,
    /** Admin view of the settings: key values never leave the server, only whether they are set. */
    publicSettings(s = settings()) {
      const show = (p) => ({ ...p, key_set: !!keyFor(p), key_source: keySource(p), key_hint: hint(keyFor(p)) });
      return { ...s, primary: show(s.primary), fallback: show(s.fallback), mock_available: mockAllowed(), prices: CLAUDE_PRICES };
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
      return s;
    },
    /** Try a provider as typed on the page (a pasted key is used for the test but not saved). */
    test: (p) => {
      const typed = typeof p?.api_key === 'string' ? p.api_key : undefined;
      return testProvider({ ...cleanProvider(p), api_key: typed });
    },
    usage() {
      const since = startOfMonth(now());
      return { ...siteStatus(), month_start: since, ...store.aiUsage(since) };
    },
  };
}

const pick = (v, locale) => (v && typeof v === 'object' ? (v[locale] ?? v.en ?? '') : (v ?? ''));
function findKp(content, kp) {
  for (const u of content.units || []) for (const k of u.kps) if (k.id === kp) return k;
  return null;
}
function findKpTitle(content, kp) {
  for (const u of content.units || []) for (const k of u.kps) if (k.id === kp) return k.title?.en;
  return kp;
}
