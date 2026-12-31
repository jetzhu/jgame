// Step-by-step help for "Sign in with Microsoft" on the email settings page: getting a free directory (Azure free
// account) for a personal Microsoft account, registering jcode as an app, and connecting it. Anyone can open it, so
// a parent can follow it on another device or pass it to another family. #/help/mail-microsoft
import { t } from './i18n.js';
import { CopyButton } from './email.jsx';

const NATIVE_CLIENT = 'https://login.microsoftonline.com/common/oauth2/nativeclient';
const PARTS = [
  { id: 'dir', steps: 7, why: true },
  { id: 'reg', steps: 6 },
  { id: 'auth', steps: 5 },
  { id: 'perm', steps: 4 },
  { id: 'connect', steps: 6 },
];
const FIXES = 6;

export function MsMailGuide() {
  return (
    <div class="guide-page">
      <p class="crumbs">
        <a href="#/admin/mail">{t('guide.ms.back')}</a>
      </p>
      <h2 class="page-title">{t('guide.ms.title')}</h2>
      <p>{t('guide.ms.intro')}</p>
      <section class="card">
        <h2>{t('guide.ms.needTitle')}</h2>
        <ul>
          {[1, 2, 3].map((n) => (
            <li>{t(`guide.ms.need${n}`)}</li>
          ))}
        </ul>
      </section>
      {PARTS.map((p) => (
        <section class="card" id={`guide-${p.id}`}>
          <h2>{t(`guide.ms.${p.id}.title`)}</h2>
          {p.why ? <p class="muted">{t(`guide.ms.${p.id}.why`)}</p> : null}
          <ol class="steps">
            {Array.from({ length: p.steps }, (_, i) => (
              <li>
                {t(`guide.ms.${p.id}.s${i + 1}`)}
                {p.id === 'auth' && i === 2 ? (
                  <div class="code-row">
                    <code>{NATIVE_CLIENT}</code> <CopyButton text={NATIVE_CLIENT} />
                  </div>
                ) : null}
              </li>
            ))}
          </ol>
        </section>
      ))}
      <section class="card" id="guide-fix">
        <h2>{t('guide.ms.fix.title')}</h2>
        <dl class="guide-fixes">
          {Array.from({ length: FIXES }, (_, i) => (
            <>
              <dt>{t(`guide.ms.fix.${i + 1}q`)}</dt>
              <dd>{t(`guide.ms.fix.${i + 1}a`)}</dd>
            </>
          ))}
        </dl>
      </section>
      <section class="card">
        <h2>{t('guide.ms.later.title')}</h2>
        <p>{t('guide.ms.later.text')}</p>
      </section>
      <p class="crumbs">
        <a href="#/admin/mail">{t('guide.ms.back')}</a>
      </p>
    </div>
  );
}
