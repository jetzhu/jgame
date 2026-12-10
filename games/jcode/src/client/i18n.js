// UI strings in English and Simplified Chinese. t(key, vars) looks up the current locale and falls back to English.
import en from './locales/en.json' with { type: 'json' };
import zh from './locales/zh.json' with { type: 'json' };

export const LOCALES = { en: { name: 'English', strings: en }, zh: { name: '简体中文', strings: zh } };
export const DEFAULT_LOCALE = 'en';
const STORE_KEY = 'jcode.locale';

let current = DEFAULT_LOCALE;

/** A ?lang= link wins (so a link can open in Chinese), then the saved choice, else English (Chinese is chosen explicitly). */
export function initialLocale(storage = globalThis.localStorage, search = globalThis.location?.search ?? '') {
  const fromUrl = new URLSearchParams(search).get('lang');
  if (fromUrl && LOCALES[fromUrl]) return fromUrl;
  const saved = storage?.getItem?.(STORE_KEY);
  return saved && LOCALES[saved] ? saved : DEFAULT_LOCALE;
}

export function setLocale(locale, storage = globalThis.localStorage) {
  if (!LOCALES[locale]) return;
  current = locale;
  storage?.setItem?.(STORE_KEY, locale);
  if (globalThis.document) document.documentElement.lang = locale === 'zh' ? 'zh-Hans' : 'en';
}

export const getLocale = () => current;

export function t(key, vars = {}) {
  const s = LOCALES[current].strings[key] ?? LOCALES[DEFAULT_LOCALE].strings[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

/** Is there a string for this key? */
export const has = (key) => key in LOCALES[DEFAULT_LOCALE].strings;

/** Pick the current language from a content string {en, zh}; plain strings pass through. */
export function pick(obj) {
  if (obj == null || typeof obj !== 'object') return obj ?? '';
  return obj[current] ?? obj[DEFAULT_LOCALE] ?? '';
}
