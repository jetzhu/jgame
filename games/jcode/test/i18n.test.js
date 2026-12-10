// Every UI string exists in English and Simplified Chinese (R-I18N-1, R-I18N-5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOCALES, DEFAULT_LOCALE, initialLocale, setLocale, getLocale, t } from '../src/client/i18n.js';

const memStore = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
};

test('en and zh have exactly the same keys, all non-empty', () => {
  const en = Object.keys(LOCALES.en.strings).sort();
  const zh = Object.keys(LOCALES.zh.strings).sort();
  assert.deepEqual(zh, en);
  for (const [code, { strings }] of Object.entries(LOCALES)) {
    for (const [k, v] of Object.entries(strings)) assert.ok(typeof v === 'string' && v.trim(), `${code}:${k} is empty`);
  }
});

test('Chinese strings are actually Chinese (except names kept in Latin script)', () => {
  const keepLatin = new Set(['app.name', 'check.wasm', 'ai.kind.anthropic']); // product names
  for (const [k, v] of Object.entries(LOCALES.zh.strings)) {
    if (keepLatin.has(k)) continue;
    assert.match(v, /[一-鿿]/, `zh:${k} has no Chinese characters: ${v}`);
  }
});

test('placeholders match between languages', () => {
  const vars = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const [k, v] of Object.entries(LOCALES.en.strings)) assert.deepEqual(vars(LOCALES.zh.strings[k]), vars(v), k);
});

test('English is the default; a saved choice wins', () => {
  assert.equal(DEFAULT_LOCALE, 'en');
  assert.equal(initialLocale(memStore()), 'en');
  assert.equal(initialLocale(memStore({ 'jcode.locale': 'zh' })), 'zh');
  assert.equal(initialLocale(memStore({ 'jcode.locale': 'xx' })), 'en');
});

test('a ?lang= link overrides the saved choice; unknown values are ignored', () => {
  assert.equal(initialLocale(memStore(), '?lang=zh'), 'zh');
  assert.equal(initialLocale(memStore({ 'jcode.locale': 'zh' }), '?lang=en'), 'en');
  assert.equal(initialLocale(memStore({ 'jcode.locale': 'zh' }), '?lang=fr'), 'zh');
});

test('t() follows the current locale and falls back to the key', () => {
  const store = memStore();
  setLocale('zh', store);
  assert.equal(getLocale(), 'zh');
  assert.equal(t('check.ok'), '就绪');
  assert.equal(store.getItem('jcode.locale'), 'zh');
  setLocale('en', store);
  assert.equal(t('check.ok'), 'ready');
  assert.equal(t('no.such.key'), 'no.such.key');
  setLocale('xx', store);
  assert.equal(getLocale(), 'en', 'unknown locales are ignored');
});

test('every UI string key used in the client exists', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const dir = new URL('../src/client/', import.meta.url).pathname;
  const keys = new Set(Object.keys(LOCALES.en.strings));
  const namespaces = new Set([...keys].map((k) => k.split('.')[0]));
  const used = new Set();
  for (const f of fs.readdirSync(dir).filter((f) => /\.(js|jsx)$/.test(f))) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const m of src.matchAll(/'([a-z]+)\.([a-zA-Z0-9.]+)'/g)) if (namespaces.has(m[1])) used.add(`${m[1]}.${m[2]}`);
  }
  // keys built at run time: t(`type.${ch.type}`), t(`level.${l}`), t(`read.ask.${ch.ask}`)
  const { TYPES } = await import('../src/content/validate.js');
  for (const ty of TYPES) used.add(`type.${ty}`);
  for (const l of ['new', 'attempted', 'familiar', 'proficient', 'mastered']) used.add(`level.${l}`);
  for (const a of ['type', 'value', 'error']) used.add(`read.ask.${a}`);
  for (const r of ['gap', 'easier', 'break', 'continue', 'next', 'review', 'more']) used.add(`why.${r}`);
  for (const l of ['familiar', 'proficient', 'mastered', 'drop']) used.add(`levelUp.${l}`);
  for (const r of ['attempted', 'p', 'recent', 'proficient', 'review', 'drop']) used.add(`reason.${r}`);
  for (const k of ['signedOut', 'failed']) used.add(`save.${k}`);
  for (const k of ['stuck', 'error', 'idea']) used.add(`coach.quick.${k}`);
  for (const k of ['slowDown', 'failed']) used.add(`coach.${k}`);
  for (const k of ['hint', 'blocked']) used.add(`family.src.${k}`);
  for (const k of ['price_in', 'price_out', 'price_cache_read', 'price_cache_write']) used.add(`ai.${k}`);
  for (const k of ['anthropic', 'openai', 'mock', 'none']) used.add(`ai.kind.${k}`);
  const missing = [...used].filter((k) => !keys.has(k));
  assert.deepEqual(missing, []);
  assert.ok(used.size > 40, `found ${used.size} keys in use`);
});
