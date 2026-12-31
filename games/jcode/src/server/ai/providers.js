// AI providers behind one interface:
//   complete({system, messages:[{role:'user'|'assistant', content}], maxTokens}) → {text, usage:{input, output, cache_read, cache_write}, model}
// Errors are thrown as ProviderError with a short code (no_key, refused, timeout, unavailable, bad_config, http_<status>).
//
//   anthropic  Claude through the official SDK. API key from an environment variable (never stored in the database or
//              sent to the browser). Effort "low": tutor replies are short. Refusals are checked before the text is
//              used, and Opus/Fable models get server-side refusal fallbacks.
//   openai     Any OpenAI-compatible /chat/completions server: local models (Ollama, LM Studio, llama.cpp, vLLM) or
//              cloud services. Base URL + model + optional key from an environment variable.
//   mock       Canned replies for tests. Only when JCODE_AI_MOCK=1.
import dns from 'node:dns/promises';
import net from 'node:net';
import Anthropic from '@anthropic-ai/sdk';
import { cleanReply } from './guard.js';

export class ProviderError extends Error {
  constructor(code, detail = '') {
    super(detail ? `${code}: ${detail}` : code);
    this.code = code;
  }
}

export const TIMEOUT_MS = 30000;
// Thinking counts toward max_tokens on Claude models with thinking always on, so leave room beyond the short reply.
const CLAUDE_MAX_TOKENS = 3000;
// Reasoning models (vLLM, Ollama) count their thinking toward max_tokens too.
const OPENAI_MAX_TOKENS = 2000;
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
/** Models that take server-side refusal fallbacks (Haiku has none). */
const takesFallbacks = (model) => /^claude-(opus|fable|mythos)-/.test(model);

/** Env var names a provider may read its key from (so a setting can't be pointed at some other secret). */
// (never the mail password: an AI provider can't be pointed at it)
export const KEY_ENV = /^(ANTHROPIC_API_KEY|OPENAI_API_KEY|JCODE_(?!SMTP_PASSWORD$)[A-Z0-9_]{1,40})$/;
let secrets = null;
/** Where keys saved from the admin page live (src/server/ai/secrets.js). */
export const useSecrets = (s) => {
  secrets = s;
};

/**
 * The key for a provider: one typed for a connection test (api_key, never saved by this), else one saved from the
 * admin page (key_ref), else an environment variable (key_env).
 */
export function keyFor(p) {
  if (typeof p.api_key === 'string' && p.api_key.trim()) return p.api_key.trim();
  const saved = p.key_ref && secrets ? secrets.get(p.key_ref) : '';
  if (saved) return saved;
  return p.key_env && KEY_ENV.test(p.key_env) ? process.env[p.key_env] || '' : '';
}
/** Where the key comes from: 'typed' | 'saved' | 'env' | null. */
export function keySource(p) {
  if (typeof p.api_key === 'string' && p.api_key.trim()) return 'typed';
  if (p.key_ref && secrets?.get(p.key_ref)) return 'saved';
  if (p.key_env && KEY_ENV.test(p.key_env) && process.env[p.key_env]) return 'env';
  return null;
}
export const mockAllowed = () => process.env.JCODE_AI_MOCK === '1';

/** Can this provider be called at all (configured, key present when needed)? */
export function usable(p) {
  if (!p || p.kind === 'none') return false;
  if (p.kind === 'anthropic') return !!p.model && !!keyFor(p);
  if (p.kind === 'openai') return !!p.model && /^https?:\/\//.test(p.base_url || '');
  if (p.kind === 'mock') return mockAllowed();
  return false;
}

// ------------------------------------------------------------------------------------------ families' own services
// A family's own provider is called by this server, so it must be a public cloud service: https, and a host that is
// not (and does not resolve to) a loopback, private, link-local or other special address. Otherwise a family could
// point it at the site's own network (the local AI server, other services on this machine).

const PRIVATE = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]])
  PRIVATE.addSubnet(a, n, 'ipv4');
// IPv6: unspecified and IPv4-compatible (::/96, includes ::1), IPv4-translated (IPv4-mapped is checked as IPv4
// by BlockList itself; listing ::ffff:0:0/96 would block every IPv4 address), NAT64, discard, Teredo,
// 6to4 (both carry an IPv4 address), unique local, site-local (old), link-local, multicast
for (const [a, n] of [['::', 96], ['::ffff:0:0:0', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 32], ['2002::', 16], ['fc00::', 7], ['fec0::', 10], ['fe80::', 10], ['ff00::', 8]])
  PRIVATE.addSubnet(a, n, 'ipv6');

/** Is this IP address one a family's provider may not use? */
export function privateAddress(ip) {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (v4) return PRIVATE.check(v4[1], 'ipv4');
  const type = net.isIP(ip);
  if (!type) return true;
  return PRIVATE.check(ip, type === 4 ? 'ipv4' : 'ipv6');
}

/** What's wrong with a family's provider address, from the text alone: 'invalid' | 'https' | 'private' | null. */
export function publicHostProblem(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return 'invalid';
  }
  if (u.protocol !== 'https:') return 'https';
  if (u.username || u.password) return 'invalid';
  const h = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!h || h === 'localhost' || /\.(localhost|local|internal|lan|home|arpa)$/.test(h) || !h.includes('.') && !net.isIP(h)) return 'private';
  if (net.isIP(h) && privateAddress(h)) return 'private';
  return null;
}

/** Check a family's provider address just before calling it, by where its name resolves now. */
export async function assertPublic(url, lookup = dns.lookup) {
  const problem = publicHostProblem(url);
  if (problem) throw new ProviderError('bad_config', `address: ${problem}`);
  const h = new URL(url).hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(h)) return;
  let addrs;
  try {
    addrs = await lookup(h, { all: true });
  } catch (e) {
    throw new ProviderError('unavailable', `lookup: ${e.code || e.message}`);
  }
  if (!addrs.length || addrs.some((a) => privateAddress(a.address))) throw new ProviderError('bad_config', 'address: private');
}

export function createProvider(p, { fetchImpl = globalThis.fetch, lookup = dns.lookup } = {}) {
  if (p.kind === 'anthropic') return anthropicProvider(p, fetchImpl);
  if (p.kind === 'openai') return openaiProvider(p, fetchImpl, lookup);
  if (p.kind === 'mock' && mockAllowed()) return mockProvider(p);
  throw new ProviderError('bad_config', `unknown provider ${p.kind}`);
}

// ------------------------------------------------------------------------------------------ Claude

function anthropicProvider(p, fetchImpl) {
  const apiKey = keyFor(p);
  if (!apiKey) throw new ProviderError('no_key', p.key_env);
  const client = new Anthropic({ apiKey, timeout: TIMEOUT_MS, maxRetries: 1, ...(fetchImpl !== globalThis.fetch ? { fetch: fetchImpl } : {}) });
  return {
    async complete({ system, messages, maxTokens = CLAUDE_MAX_TOKENS }) {
      const params = {
        model: p.model,
        max_tokens: maxTokens,
        system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
        messages,
        output_config: { effort: 'low' },
      };
      let r;
      try {
        r = takesFallbacks(p.model)
          ? await client.beta.messages.create({ ...params, betas: [FALLBACK_BETA], fallbacks: 'default' })
          : await client.messages.create(params);
      } catch (e) {
        throw mapAnthropicError(e);
      }
      if (r.stop_reason === 'refusal') throw new ProviderError('refused', r.stop_details?.category || '');
      const text = r.content
        .filter((b) => b.type === 'text')
        .map((b) => b.text)
        .join('');
      const u = r.usage || {};
      return {
        text: text.trim(),
        model: r.model || p.model,
        usage: { input: u.input_tokens || 0, output: u.output_tokens || 0, cache_read: u.cache_read_input_tokens || 0, cache_write: u.cache_creation_input_tokens || 0 },
      };
    },
  };
}

function mapAnthropicError(e) {
  if (e instanceof Anthropic.APIConnectionTimeoutError) return new ProviderError('timeout');
  if (e instanceof Anthropic.APIConnectionError) return new ProviderError('unavailable', e.message);
  if (e instanceof Anthropic.AuthenticationError) return new ProviderError('bad_key');
  if (e instanceof Anthropic.PermissionDeniedError) return new ProviderError('forbidden', e.message);
  if (e instanceof Anthropic.NotFoundError) return new ProviderError('bad_model', e.message);
  if (e instanceof Anthropic.RateLimitError) return new ProviderError('rate_limited');
  if (e instanceof Anthropic.BadRequestError) return new ProviderError('bad_request', e.message);
  if (e instanceof Anthropic.APIError) return new ProviderError(`http_${e.status ?? 'error'}`, e.message);
  return new ProviderError('unavailable', String(e?.message || e));
}

// ------------------------------------------------------------------------------------------ OpenAI-compatible

function openaiProvider(p, fetchImpl, lookup) {
  const url = `${String(p.base_url).replace(/\/+$/, '')}/chat/completions`;
  const key = keyFor(p);
  return {
    async complete({ system, messages, maxTokens = OPENAI_MAX_TOKENS }) {
      if (p.public_only) await assertPublic(url, lookup);
      let res;
      try {
        res = await fetchImpl(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
          body: JSON.stringify({ model: p.model, messages: [{ role: 'system', content: system }, ...messages], max_tokens: maxTokens, stream: false }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
          ...(p.public_only ? { redirect: 'error' } : {}),
        });
      } catch (e) {
        throw new ProviderError(e?.name === 'TimeoutError' ? 'timeout' : 'unavailable', String(e?.message || e));
      }
      if (!res.ok) throw new ProviderError(res.status === 401 ? 'bad_key' : res.status === 404 ? 'bad_model' : `http_${res.status}`, (await res.text().catch(() => '')).slice(0, 200));
      const d = await res.json().catch(() => null);
      const choice = d?.choices?.[0];
      const text = choice?.message?.content;
      // a reasoning model that ran out of room while thinking has no answer yet
      if (choice?.finish_reason === 'length' && !cleanReply(text)) throw new ProviderError('truncated');
      if (typeof text !== 'string') throw new ProviderError('bad_response');
      return { text: cleanReply(text), model: d.model || p.model, usage: { input: d.usage?.prompt_tokens || 0, output: d.usage?.completion_tokens || 0, cache_read: 0, cache_write: 0 } };
    },
  };
}

// ------------------------------------------------------------------------------------------ mock (tests)

/**
 * Replies depend on the kid's question, so tests can steer them:
 *   "leak" → shows the reference solution every time · "leak once" → only the first time · "fail" → throws ·
 *   "english" → always English · anything else → a short question in the right language.
 */
function mockProvider(p) {
  let calls = 0;
  return {
    async complete({ system, messages }) {
      calls++;
      const last = messages[messages.length - 1].content;
      const said = (last.match(/<kid_says>\n([\s\S]*?)\n<\/kid_says>/) || [])[1] || '';
      const solution = (last.match(/<reference_solution_for_coach_only>\n([\s\S]*?)\n<\/reference_solution_for_coach_only>/) || [])[1] || '';
      const zh = system.includes('简体中文') && !/english/i.test(said);
      const stricter = /broke a rule|违反了规则/.test(last);
      if (/fail/i.test(said)) throw new ProviderError('unavailable', 'mock failure');
      if (last.includes('<weekly_facts>')) {
        const text = system.includes('简体中文')
          ? '这周孩子练习了几次，进步很明显。数字和文字的区别还需要多练。下周可以先做几道复习题，再继续学新的技能。'
          : 'Your child practiced on a few days this week and moved up in several skills. Telling numbers from text still trips them up now and then. Next week, start with the reviews that are due, then keep going with the next skill.';
        return { text, model: p.model || 'mock', usage: { input: 800 + calls, output: 80, cache_read: 0, cache_write: 0 } };
      }
      let text;
      if (/leak once/i.test(said) && !stricter) text = `Here you go:\n\`\`\`python\n${solution}\n\`\`\``;
      else if (/leak/i.test(said) && !/leak once/i.test(said)) text = `Here you go:\n\`\`\`python\n${solution}\n\`\`\``;
      else text = zh ? '看看 `input()` 给你的是什么类型？试试打印它的 `type()`。' : 'What type does `input()` give you back? Try printing its `type()`.';
      return { text, model: p.model || 'mock', usage: { input: 1000 + calls, output: 50, cache_read: 0, cache_write: 0 } };
    },
  };
}

/** A tiny request to check the settings work: {ok, model, latency_ms, error?}. */
export async function testProvider(p, opts) {
  const t0 = Date.now();
  try {
    if (!usable(p)) throw new ProviderError(p.kind === 'anthropic' && !keyFor(p) ? 'no_key' : 'bad_config');
    const r = await createProvider(p, opts).complete({ system: 'You are a connection test.', messages: [{ role: 'user', content: 'Reply with the single word OK.' }], maxTokens: p.kind === 'anthropic' ? 1000 : 50 });
    return { ok: true, model: r.model, reply: r.text.slice(0, 40), latency_ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, error: e.code || 'unavailable', detail: String(e.message || '').slice(0, 200), latency_ms: Date.now() - t0 };
  }
}
