// The weekly summary by email: one email per parent, a section per child, for the week that just ended
// (Monday–Sunday, server local time). Sent on Monday from the hour set on the admin page; a server that was down then
// sends it when it is back, the same week. Only to confirmed addresses, once per parent and week, and only for weeks
// that ended after the parent turned the email on. Text comes from the same locale files as the pages.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { weekOf, weeklySummary, SUMMARIES_PER_WEEK } from './weekly.js';

const HOUR = 3600000;
const RETRIES = 3; // failed sends of one week's email, an hour apart at least
const BUSY_NUDGE = 3; // times the Basic tutor was busy in a week before the email suggests the family's own AI key
const LOCALE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../client/locales');
const STRINGS = Object.fromEntries(['en', 'zh'].map((l) => [l, JSON.parse(fs.readFileSync(path.join(LOCALE_DIR, `${l}.json`), 'utf8'))]));

export const mailLocale = (l) => (l === 'zh' ? 'zh' : 'en');
export function tr(locale, key, vars = {}) {
  const s = STRINGS[mailLocale(locale)][key] ?? STRINGS.en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}
const pick = (v, locale) => (v && typeof v === 'object' ? v[mailLocale(locale)] || v.en || '' : v || '');
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** 'YYYY-MM-DD' → "Dec 7" / "12月7日" */
export function dayText(day, locale) {
  const [y, m, d] = day.split('-').map(Number);
  if (mailLocale(locale) === 'zh') return `${m}月${d}日`;
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** The week that ended most recently before `ms`. */
export const lastWeek = (ms) => weekOf(weekOf(ms).from - 1);
/** When a week's email is due: the Monday after it, at the send hour (local time). */
export function sendTime(week, hour) {
  const d = new Date(week.to);
  d.setHours(hour, 0, 0, 0);
  return d.getTime();
}

function findKp(content, id) {
  for (const u of content.units) for (const k of u.kps) if (k.id === id) return k;
  return null;
}

/**
 * Subject, text and HTML of one parent's weekly email.
 * kids: [{learner, summary, ai: text|null, url}]; links: {site, off}
 */
export function renderWeekly({ parent, kids, week, locale, content, links, nudge = null }) {
  const L = mailLocale(locale);
  const t = (k, v) => tr(L, k, v);
  const title = (kp) => pick(findKp(content, kp)?.title, L) || kp;
  const level = (l) => t(`level.${l}`);
  const range = `${dayText(week.start, L)} – ${dayText(week.end, L)}`;
  const subject = t('mail.weeklySubject', { names: kids.map((k) => k.learner.display_name).join(', '), range });
  const cmp = (cur, prev) => (prev == null ? '' : cur === prev ? t('week.same') : cur > prev ? t('week.up', { n: cur - prev }) : t('week.down', { n: prev - cur }));

  const text = [t('mail.hello', { name: parent.display_name }), '', t('mail.weeklyIntro', { range }), ''];
  const html = [
    `<div style="font-family:system-ui,-apple-system,'Segoe UI',sans-serif;max-width:600px;margin:0 auto;color:#1f2933;line-height:1.5">`,
    `<p>${esc(t('mail.hello', { name: parent.display_name }))}</p>`,
    `<p>${esc(t('mail.weeklyIntro', { range }))}</p>`,
  ];

  for (const { learner, summary: s, ai, url } of kids) {
    text.push(`== ${learner.avatar || ''} ${learner.display_name} ==`.replace('  ', ' '));
    html.push(`<h2 style="font-size:20px;margin:28px 0 8px;border-bottom:1px solid #d9e2ec;padding-bottom:4px">${esc(learner.avatar || '')} ${esc(learner.display_name)}</h2>`);
    if (s.attempts === 0) {
      text.push(t('week.none'));
      html.push(`<p style="color:#52606d">${esc(t('week.none'))}</p>`);
    } else {
      const tiles = [
        [s.days, t('week.days'), cmp(s.days, s.previous.days)],
        [s.minutes, t('week.minutes'), cmp(s.minutes, s.previous.minutes)],
        [s.solved, t('week.solved', { n: s.attempts }), cmp(s.solved, s.previous.solved)],
        [s.first_try, t('week.firstTry'), ''],
      ];
      for (const [v, label, c] of tiles) text.push(`- ${v} ${label}${c ? ` (${c})` : ''}`);
      html.push(
        `<table role="presentation" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:separate;border-spacing:6px"><tr>` +
          tiles
            .map(
              ([v, label, c]) =>
                `<td style="background:#f0f4f8;border-radius:8px;padding:10px;vertical-align:top;width:25%"><div style="font-size:24px;font-weight:700">${esc(v)}</div><div style="font-size:13px">${esc(label)}</div>${c ? `<div style="font-size:12px;color:#52606d">${esc(c)}</div>` : ''}</td>`,
            )
            .join('') +
          `</tr></table>`,
      );
      const lists = [];
      if (s.level_ups.length) lists.push([t('week.movedUp'), s.level_ups.map((m) => `${title(m.kp)}: ${level(m.from)} → ${level(m.to)}`)]);
      if (s.drops.length) lists.push([t('week.slipped'), s.drops.map((m) => `${title(m.kp)}: ${level(m.from)} → ${level(m.to)}`)]);
      if (s.mistakes.length) lists.push([t('week.mixups'), s.mistakes.map((m) => `${pick(content.misconceptions[m.tag]?.coach, L) || m.tag} (×${m.n})`)]);
      const also = [];
      if (s.reviews.passed || s.reviews.missed) also.push(t('week.reviews', { passed: s.reviews.passed, missed: s.reviews.missed }));
      if (s.coach_questions) also.push(t('week.coach', { n: s.coach_questions }));
      if (also.length) lists.push([t('week.also'), also]);
      for (const [h, items] of lists) {
        text.push('', `${h}:`, ...items.map((i) => `  * ${i}`));
        html.push(`<h3 style="font-size:15px;margin:14px 0 4px">${esc(h)}</h3><ul style="margin:0;padding-left:20px">${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`);
      }
    }
    const ahead = [];
    if (s.due_reviews.length) ahead.push({ text: t('week.dueReviews', { n: s.due_reviews.length, skills: s.due_reviews.slice(0, 4).map((r) => title(r.kp)).join(', ') }) });
    for (const f of s.focus) {
      const khan = findKp(content, f.kp)?.khan;
      ahead.push({ text: t('week.focus', { skill: title(f.kp) }), link: khan?.url, linkText: khan ? `Khan Academy: ${khan.title}` : '' });
    }
    if (ahead.length) {
      text.push('', `${t('week.ahead')}:`, ...ahead.map((a) => `  * ${a.text}${a.link ? ` (${a.linkText}: ${a.link})` : ''}`));
      html.push(
        `<h3 style="font-size:15px;margin:14px 0 4px">${esc(t('week.ahead'))}</h3><ul style="margin:0;padding-left:20px">${ahead
          .map((a) => `<li>${esc(a.text)}${a.link ? ` · <a href="${esc(a.link)}">${esc(a.linkText)}</a>` : ''}</li>`)
          .join('')}</ul>`,
      );
    }
    if (ai) {
      text.push('', ai, `(${t('mail.aiBy')})`);
      html.push(`<blockquote style="margin:14px 0;padding:10px 14px;background:#fffbea;border-left:4px solid #f0b429;border-radius:4px"><p style="margin:0">${esc(ai)}</p><p style="margin:6px 0 0;font-size:12px;color:#52606d">${esc(t('mail.aiBy'))}</p></blockquote>`);
    }
    if (url) {
      text.push('', `${t('mail.openPage', { name: learner.display_name })}: ${url}`);
      html.push(`<p><a href="${esc(url)}" style="color:#2463eb">${esc(t('mail.openPage', { name: learner.display_name }))} →</a></p>`);
    }
    text.push('');
  }

  // the Basic tutor was often busy for this family: suggest their own AI key (once in the email, never to kids)
  if (nudge) {
    text.push(`💡 ${t('mail.basicBusy', { n: nudge.busy })}`, links.family ? `${t('mail.basicBusyLink')}: ${links.family}` : '', '');
    html.push(
      `<p style="margin:18px 0;padding:10px 14px;background:#eef6ff;border-radius:4px">💡 ${esc(t('mail.basicBusy', { n: nudge.busy }))}${
        links.family ? ` <a href="${esc(links.family)}" style="color:#2463eb">${esc(t('mail.basicBusyLink'))} →</a>` : ''
      }</p>`,
    );
  }
  text.push('--', t('mail.why'));
  if (links.off) text.push(`${t('mail.stop')}: ${links.off}`);
  html.push(
    `<hr style="border:none;border-top:1px solid #d9e2ec;margin:28px 0 10px"><p style="font-size:12px;color:#52606d">${esc(t('mail.why'))}${
      links.off ? ` <a href="${esc(links.off)}" style="color:#52606d">${esc(t('mail.stop'))}</a>` : ''
    }</p></div>`,
  );
  return { subject, text: text.join('\n'), html: html.join('\n') };
}

/** The address-confirmation email. */
export function renderConfirm({ parent, locale, link }) {
  const t = (k, v) => tr(locale, k, v);
  const lines = [t('mail.hello', { name: parent.display_name }), '', t('mail.confirmBody'), link, '', t('mail.confirmIgnore')];
  return {
    subject: t('mail.confirmSubject'),
    text: lines.join('\n'),
    html: `<div style="font-family:system-ui,sans-serif;max-width:600px;color:#1f2933;line-height:1.5"><p>${esc(lines[0])}</p><p>${esc(t('mail.confirmBody'))}</p><p><a href="${esc(link)}" style="display:inline-block;background:#2463eb;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">${esc(t('mail.confirmButton'))}</a></p><p style="font-size:12px;color:#52606d">${esc(link)}</p><p style="font-size:12px;color:#52606d">${esc(t('mail.confirmIgnore'))}</p></div>`,
  };
}

/** "Choose a new password": the link a parent asked for on the sign-in page. */
export function renderReset({ parent, locale, link }) {
  const t = (k, v) => tr(locale, k, v);
  const body = t('mail.resetBody', { username: parent.username });
  const lines = [t('mail.hello', { name: parent.display_name }), '', body, link, '', t('mail.resetIgnore')];
  return {
    subject: t('mail.resetSubject'),
    text: lines.join('\n'),
    html: `<div style="font-family:system-ui,sans-serif;max-width:600px;color:#1f2933;line-height:1.5"><p>${esc(lines[0])}</p><p>${esc(body)}</p><p><a href="${esc(link)}" style="display:inline-block;background:#2463eb;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">${esc(t('mail.resetButton'))}</a></p><p style="font-size:12px;color:#52606d">${esc(link)}</p><p style="font-size:12px;color:#52606d">${esc(t('mail.resetIgnore'))}</p></div>`,
  };
}

/** A short security notice to a parent's confirmed address: the password or the address was changed. */
export function renderNotice({ parent, locale, key, vars = {} }) {
  const t = (k, v) => tr(locale, k, v);
  const body = t(key, { username: parent.username, ...vars });
  const lines = [t('mail.hello', { name: parent.display_name }), '', body, '', t('mail.noticeNotYou')];
  return {
    subject: t('mail.noticeSubject'),
    text: lines.join('\n'),
    html: `<div style="font-family:system-ui,sans-serif;max-width:600px;color:#1f2933;line-height:1.5"><p>${esc(lines[0])}</p><p>${esc(body)}</p><p style="font-size:12px;color:#52606d">${esc(t('mail.noticeNotYou'))}</p></div>`,
  };
}

/**
 * The weekly sender. tick() is run every few minutes by server.js; sendNow() serves the parent's "send it now" button.
 */
export function createWeeklyMail({ store, mailer, tutor = null, now = Date.now, log = console }) {
  let running = false;

  async function compose(parent, week, siteUrl, { ai = true } = {}) {
    const locale = mailLocale(parent.locale);
    const kids = [];
    for (const learner of store.learners(parent.family_id)) {
      if (learner.disabled) continue;
      const summary = weeklySummary(store, learner.id, week);
      let text = store.summary(learner.id, week.start, locale)?.text || null;
      const aiOk = ai && parent.weekly_ai && summary.attempts > 0 && tutor && tutor.summaryAvailable(learner) && store.summaryCount(learner.id, week.start) < SUMMARIES_PER_WEEK;
      if (!text && aiOk) {
        try {
          text = (await tutor.summarize(learner, summary, locale)).text;
        } catch (e) {
          log.warn?.(`weekly email: no AI note for learner ${learner.id}: ${e.code || e.message}`);
        }
      }
      kids.push({ learner, summary, ai: text, url: siteUrl ? `${siteUrl}#/family/${learner.id}` : '' });
    }
    if (!kids.length) return null;
    const links = { off: siteUrl && parent.email_off ? `${siteUrl}#/email/off/${parent.email_off}` : '', family: siteUrl ? `${siteUrl}#/family` : '' };
    const busy = store.familyBusyCount(parent.family_id, week.from, week.to);
    return renderWeekly({ parent, kids, week, locale, content: store.content, links, nudge: busy >= BUSY_NUDGE ? { busy } : null });
  }

  /** Send one parent the email for one week. Returns {ok, code?}. */
  async function sendWeek(parent, week, { siteUrl = mailer.settings().site_url, kind = 'weekly' } = {}) {
    const msg = await compose(parent, week, siteUrl);
    if (!msg) return { ok: false, code: 'no_kids' };
    const off = siteUrl && parent.email_off ? `${siteUrl}#/email/off/${parent.email_off}` : '';
    try {
      await mailer.send({ to: parent.email, ...msg, headers: off ? { 'List-Unsubscribe': `<${off}>` } : undefined });
      store.addMailLog({ user_id: parent.id, kind, week_start: week.start, to_addr: parent.email, status: 'sent' });
      return { ok: true };
    } catch (e) {
      store.addMailLog({ user_id: parent.id, kind, week_start: week.start, to_addr: parent.email, status: 'failed', error: `${e.code}: ${e.message}` });
      return { ok: false, code: e.code || 'ESEND' };
    }
  }

  /** Send every weekly email that is due. Returns what it did (for logs and tests). */
  async function tick() {
    if (running) return { skipped: 'running' };
    running = true;
    try {
      const s = mailer.settings();
      if (!mailer.ready(s)) return { skipped: 'off' };
      const t = now();
      const week = lastWeek(t);
      const due = sendTime(week, s.send_hour);
      if (t < due) return { skipped: 'not_yet', week: week.start };
      const out = { week: week.start, sent: 0, failed: 0 };
      for (const parent of store.weeklyRecipients()) {
        if (parent.weekly_since == null || parent.weekly_since >= week.to) continue; // turned on after the week ended
        const st = store.mailStatus(parent.id, 'weekly', week.start);
        if (st.sent || st.failed >= RETRIES) continue;
        const last = st.failed ? store.lastMail(parent.id, 'weekly') : null;
        if (last && t - last.created_at < HOUR) continue;
        const r = await sendWeek(parent, week, { siteUrl: s.site_url });
        if (r.ok) out.sent++;
        else if (r.code !== 'no_kids') {
          out.failed++;
          log.warn?.(`weekly email to user ${parent.id} failed: ${r.code}`);
        }
      }
      if (out.sent || out.failed) log.log?.(`weekly email ${week.start}: ${out.sent} sent, ${out.failed} failed`);
      return out;
    } finally {
      running = false;
    }
  }

  return { tick, sendWeek, compose, lastWeek: () => lastWeek(now()) };
}
