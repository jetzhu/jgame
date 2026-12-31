// jcode client entry: header (Python status, language), hash routes, and the browser capability check.
// Sections (tabs, see nav.jsx): #/ home (today) · #/learn[/<unit>] skill map · #/problems problem list · #/play playground
// Routes: #/kp/<id> a skill · #/c/<id> a challenge · #/p/<id> a problem (#/try/<id>: old M1 demo links)
//         #/login · #/forgot · #/invite/<token> (setup, family invite, password reset) · #/family · #/family/<learner id>
//         #/admin (site admin: settings and families) · #/admin/ai (AI tutor settings, site admin only) · #/admin/mail (email settings, site admin only) · #/help/mail-microsoft (Microsoft sign-in setup guide)
//         #/email/confirm/<token> · #/email/off/<token> (links in emails) · #/warmup (the warm-up quests: placement)
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { LOCALES, initialLocale, setLocale, getLocale, t } from './i18n.js';
import { Playground, PyStatus } from './views.jsx';
import { Home, KpPage } from './home.jsx';
import { LearnPage } from './learn.jsx';
import { ProblemsPage, ProblemPage } from './problems.jsx';
import { NavTabs, sectionOf } from './nav.jsx';
import { useContent } from './content.js';
import { Challenge } from './challenge.jsx';
import { loadContentData } from './content.js';
import { LoginPage, ForgotPage, InvitePage, FamilyPage, LearnerPage, UserMenu } from './account.jsx';
import { AiAdminPage } from './ai-admin.jsx';
import { MailAdminPage, EmailConfirmPage, EmailOffPage } from './email.jsx';
import { Warmup } from './placement.jsx';
import { MsMailGuide } from './mail-guide.jsx';
import { SiteAdminPage } from './site-admin.jsx';
import { refreshSession, onSessionChange, useSession } from './session.js';
import { setContent, switchToServer } from './progress.js';
import './py.js'; // starts loading Python right away

const OLD_DEMOS = { 'demo-broken-calculator': 'io-input-02', 'demo-double-it': 'func-return-01' };

function capabilities() {
  return [
    { key: 'check.isolated', ok: globalThis.crossOriginIsolated === true },
    { key: 'check.sab', ok: typeof SharedArrayBuffer === 'function' },
    { key: 'check.worker', ok: typeof Worker === 'function' },
    { key: 'check.wasm', ok: typeof WebAssembly === 'object' },
  ];
}

function LangSwitch({ onChange }) {
  return (
    <label class="lang">
      <span class="sr-only">{t('lang.label')}</span>
      <select value={getLocale()} onChange={(e) => onChange(e.currentTarget.value)} aria-label={t('lang.label')}>
        {Object.entries(LOCALES).map(([code, l]) => (
          <option value={code}>{l.name}</option>
        ))}
      </select>
    </label>
  );
}

function SystemCheck() {
  const caps = capabilities();
  const allOk = caps.every((c) => c.ok);
  return (
    <section class="card" id="system-check" data-ok={String(allOk)}>
      <h2>{t('check.title')}</h2>
      <p class="muted">{t('check.intro')}</p>
      <ul class="checks">
        {caps.map((c) => (
          <li class={c.ok ? 'ok' : 'bad'}>
            <span class="mark" aria-hidden="true">{c.ok ? '✓' : '✗'}</span>
            <span>{t(c.key)}</span>
            <span class="state">{t(c.ok ? 'check.ok' : 'check.missing')}</span>
          </li>
        ))}
      </ul>
      <p class={allOk ? 'verdict ok' : 'verdict bad'}>{t(allOk ? 'check.allOk' : 'check.someMissing')}</p>
    </section>
  );
}

const route = () => (location.hash.replace(/^#\/?/, '').split('?')[0] || '').split('/'); // a page may read its own ?…

function App() {
  const [, setTick] = useState(0);
  useSession(); // re-render everything on sign-in/out (a kid's language may change)
  const [path, setPath] = useState(route());
  const data = useContent();
  useEffect(() => {
    const onHash = () => {
      setPath(route());
      window.scrollTo(0, 0);
    };
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);
  const changeLocale = (l) => {
    setLocale(l);
    setTick((n) => n + 1);
  };

  const isProblem = (id) => data?.kps?.get(data.kpOf.get(id))?.unit.track === 'problems';
  let page;
  if (path[0] === 'play') page = <Playground />;
  else if (path[0] === 'learn') page = <LearnPage unit={path[1]} />;
  else if (path[0] === 'problems') page = <ProblemsPage />;
  else if ((path[0] === 'p' || (path[0] === 'c' && isProblem(path[1]))) && path[1]) page = <ProblemPage id={path[1]} key={`${path[1]}/${getLocale()}`} />;
  else if ((path[0] === 'c' || path[0] === 'try') && path[1]) {
    const id = OLD_DEMOS[path[1]] || path[1];
    page = <Challenge id={id} key={`${id}/${getLocale()}`} />;
  } else if (path[0] === 'kp' && path[1]) page = <KpPage id={path[1]} />;
  else if (path[0] === 'login') page = <LoginPage />;
  else if (path[0] === 'forgot') page = <ForgotPage />;
  else if (path[0] === 'invite' && path[1]) page = <InvitePage token={path[1]} key={path[1]} />;
  else if (path[0] === 'family' && path[1]) page = <LearnerPage id={path[1]} key={path[1]} />;
  else if (path[0] === 'family') page = <FamilyPage />;
  else if (path[0] === 'admin' && !path[1]) page = <SiteAdminPage />;
  else if (path[0] === 'admin' && path[1] === 'ai') page = <AiAdminPage />;
  else if (path[0] === 'admin' && path[1] === 'mail') page = <MailAdminPage />;
  else if (path[0] === 'help' && path[1] === 'mail-microsoft') page = <MsMailGuide />;
  else if (path[0] === 'email' && path[1] === 'confirm' && path[2]) page = <EmailConfirmPage token={path[2]} key={path[2]} />;
  else if (path[0] === 'email' && path[1] === 'off' && path[2]) page = <EmailOffPage token={path[2]} key={path[2]} />;
  else if (path[0] === 'warmup') page = <Warmup key={getLocale()} />;
  else page = <Home checks={<SystemCheck />} />;

  return (
    <>
      <header class="top">
        <a class="logo" href="#/">
          <h1>
            j<span>code</span>
          </h1>
        </a>
        <NavTabs current={sectionOf(path, isProblem(path[1]))} />
        <div class="top-right">
          <PyStatus />
          <UserMenu />
          <LangSwitch onChange={changeLocale} />
        </div>
      </header>
      <main data-section={sectionOf(path, isProblem(path[1])) || 'other'}>{page}</main>
      <footer>
        <a href="/">{t('footer.back')}</a> · <a href="THIRD-PARTY-LICENSES.txt">{t('footer.licenses')}</a>
      </footer>
    </>
  );
}

setLocale(initialLocale());
loadContentData()
  .then(setContent)
  .catch(() => {}); // views show the error if it fails

// Progress follows who is signed in: a learner's lives on the server, everyone else's in this browser.
let learnerId = null;
onSessionChange((s) => {
  const id = s.user?.role === 'learner' ? s.user.id : null;
  if (id === learnerId) return;
  learnerId = id;
  switchToServer(!!id).catch(() => switchToServer(false));
});
refreshSession();
render(<App />, document.getElementById('app'));
