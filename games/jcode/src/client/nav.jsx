// The site's sections, shown as tabs in the header (a row of their own on narrow screens).
// To add a section later (Discuss, Contests, Interview practice…): add an entry here, a route in main.jsx that renders
// its page, and its label in both locale files. `match` decides which tab is highlighted for a route.
import { t } from './i18n.js';

export const SECTIONS = [
  { id: 'home', href: '#/', icon: '🏠', match: (p) => p[0] === '' },
  { id: 'learn', href: '#/learn', icon: '🗺️', match: (p, isProblem) => ['learn', 'kp', 'warmup'].includes(p[0]) || (p[0] === 'c' && !isProblem) },
  { id: 'problems', href: '#/problems', icon: '🧩', match: (p, isProblem) => ['problems', 'p'].includes(p[0]) || (p[0] === 'c' && isProblem) },
  { id: 'play', href: '#/play', icon: '🧪', match: (p) => p[0] === 'play' },
];

/** The section a route belongs to (null for account pages, which highlight no tab). */
export function sectionOf(path, isProblem = false) {
  return SECTIONS.find((s) => s.match(path, isProblem))?.id ?? null;
}

export function NavTabs({ current }) {
  return (
    <nav class="sections" aria-label={t('nav.sections')}>
      {SECTIONS.map((s) => (
        <a class={`tab ${current === s.id ? 'active' : ''}`} href={s.href} aria-current={current === s.id ? 'page' : undefined} data-section={s.id}>
          <span class="tab-icon" aria-hidden="true">
            {s.icon}
          </span>
          <span class="tab-label">{t(`nav.${s.id}`)}</span>
        </a>
      ))}
    </nav>
  );
}
