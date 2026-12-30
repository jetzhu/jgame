// The provider adapters, with the network faked: what is sent to Claude (through the official SDK) and to an
// OpenAI-compatible server, and how refusals, errors and local reasoning output are handled.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createProvider, testProvider, usable } from '../src/server/ai/providers.js';

let sent;
const fakeFetch = (reply, status = 200) => async (url, init) => {
  sent = { url: String(url), headers: new Headers(init.headers), body: JSON.parse(init.body) };
  return new Response(JSON.stringify(typeof reply === 'function' ? reply(sent) : reply), { status, headers: { 'content-type': 'application/json', 'request-id': 'req_test' } });
};
const claudeReply = (over = {}) => ({
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  model: 'claude-opus-5-5',
  content: [{ type: 'text', text: 'What type is it?' }],
  stop_reason: 'end_turn',
  usage: { input_tokens: 900, output_tokens: 40, cache_read_input_tokens: 500, cache_creation_input_tokens: 0 },
  ...over,
});
const CLAUDE = { kind: 'anthropic', model: 'claude-opus-5-5', key_env: 'ANTHROPIC_API_KEY' };

beforeEach(() => {
  process.env.ANTHROPIC_API_KEY = 'test-key-not-real';
});
afterEach(() => {
  delete process.env.ANTHROPIC_API_KEY;
});

test('Claude: low effort, cached system prompt, refusal fallbacks on Opus, no sampling parameters', async () => {
  const p = createProvider(CLAUDE, { fetchImpl: fakeFetch(claudeReply()) });
  const r = await p.complete({ system: 'rules', messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(r.text, 'What type is it?');
  assert.deepEqual(r.usage, { input: 900, output: 40, cache_read: 500, cache_write: 0 });
  assert.match(sent.url, /\/v1\/messages/);
  assert.deepEqual(sent.body.output_config, { effort: 'low' });
  assert.deepEqual(sent.body.system, [{ type: 'text', text: 'rules', cache_control: { type: 'ephemeral' } }]);
  assert.equal(sent.body.fallbacks, 'default');
  assert.match(sent.headers.get('anthropic-beta') || '', /server-side-fallback-2026-07-01/);
  for (const k of ['temperature', 'top_p', 'top_k', 'thinking']) assert.equal(k in sent.body, false, k);
  assert.ok(sent.body.max_tokens >= 2000, 'room for thinking');
});

test('Claude Haiku: no server-side fallback (the model has none)', async () => {
  const p = createProvider({ ...CLAUDE, model: 'claude-haiku-5-5' }, { fetchImpl: fakeFetch(claudeReply({ model: 'claude-haiku-5-5' })) });
  await p.complete({ system: 's', messages: [{ role: 'user', content: 'hi' }] });
  assert.equal('fallbacks' in sent.body, false);
  assert.equal(sent.headers.get('anthropic-beta'), null);
});

test('Claude: a refusal is an error, never shown as a reply; HTTP errors map to short codes', async () => {
  const refused = createProvider(CLAUDE, { fetchImpl: fakeFetch(claudeReply({ content: [], stop_reason: 'refusal', stop_details: { category: 'cyber' } })) });
  await assert.rejects(refused.complete({ system: 's', messages: [{ role: 'user', content: 'x' }] }), (e) => e.code === 'refused');
  const badKey = createProvider(CLAUDE, { fetchImpl: fakeFetch({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, 401) });
  await assert.rejects(badKey.complete({ system: 's', messages: [{ role: 'user', content: 'x' }] }), (e) => e.code === 'bad_key');
});

test('Claude without a key is not usable, and the connection test says why', async () => {
  delete process.env.ANTHROPIC_API_KEY;
  assert.equal(usable(CLAUDE), false);
  assert.deepEqual((({ ok, error }) => ({ ok, error }))(await testProvider(CLAUDE)), { ok: false, error: 'no_key' });
});

test('OpenAI-compatible (local model): system message first, no key header unless set, <think> removed', async () => {
  const LOCAL = { kind: 'openai', model: 'qwen3:8b', base_url: 'http://192.168.1.5:11434/v1/', local: true };
  const p = createProvider(LOCAL, {
    fetchImpl: fakeFetch({ model: 'qwen3:8b', choices: [{ message: { content: '<think>answer is int</think>\nWhat does type() say?' } }], usage: { prompt_tokens: 700, completion_tokens: 30 } }),
  });
  const r = await p.complete({ system: 'rules', messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(sent.url, 'http://192.168.1.5:11434/v1/chat/completions');
  assert.deepEqual(sent.body.messages[0], { role: 'system', content: 'rules' });
  assert.equal(sent.headers.get('authorization'), null);
  assert.equal(r.text, 'What does type() say?');
  assert.deepEqual(r.usage, { input: 700, output: 30, cache_read: 0, cache_write: 0 });

  process.env.JCODE_LOCAL_KEY = 'k123';
  const withKey = createProvider({ ...LOCAL, key_env: 'JCODE_LOCAL_KEY' }, { fetchImpl: fakeFetch({ choices: [{ message: { content: 'ok' } }] }) });
  await withKey.complete({ system: 's', messages: [{ role: 'user', content: 'x' }] });
  assert.equal(sent.headers.get('authorization'), 'Bearer k123');
  delete process.env.JCODE_LOCAL_KEY;

  const down = createProvider(LOCAL, { fetchImpl: fakeFetch({ error: 'model not found' }, 404) });
  await assert.rejects(down.complete({ system: 's', messages: [{ role: 'user', content: 'x' }] }), (e) => e.code === 'bad_model');
});

test('an AI provider can never be pointed at the mail password (by variable or by saved reference)', async () => {
  const { cleanProvider } = await import('../src/server/ai/tutor.js');
  const p = { kind: 'openai', model: 'm', base_url: 'http://127.0.0.1:9/v1' };
  assert.throws(() => cleanProvider({ ...p, key_env: 'JCODE_SMTP_PASSWORD' }), /key_env/);
  assert.equal(cleanProvider({ ...p, key_env: 'JCODE_LOCAL_KEY' }).key_env, 'JCODE_LOCAL_KEY', 'other JCODE_ variables still work');
  assert.equal(cleanProvider({ ...p, key_ref: 'm_0123456789abcdef' }).key_ref, '', 'mail password references are dropped');
  assert.equal(cleanProvider({ ...p, key_ref: 'k_0123456789abcdef' }).key_ref, 'k_0123456789abcdef');
});
