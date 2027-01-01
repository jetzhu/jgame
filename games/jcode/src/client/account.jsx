// Accounts: sign-in (kids pick their avatar and type a PIN on a computer a parent trusted; parents use a password),
// invite / setup / reset links, the family page, and a parent's view of one child.
import { useEffect, useState } from 'preact/hooks';
import { t, pick, has, LOCALES } from './i18n.js';
import { useSession, login, pinLogin, logout, acceptInvite, setDeviceTrust, api } from './session.js';
import { useContent } from './content.js';
import { SkillMap, LevelBadge } from './home.jsx';
import { RichText } from './coach.jsx';
import { StartingPoint, UnitProgress, WorkOn, Mistakes, ActivityChart, WeekSummary } from './dashboard.jsx';
import { EmailCard } from './email.jsx';
import { FamilyAiCard } from './family-ai.jsx';
import { ChallengesCard } from './kid-challenges.jsx';
import { SudoGate } from './sudo.jsx';

const go = (hash) => {
  location.hash = hash;
};
/** A friendly message for an API error code (err.* strings), with a generic fallback. */
const errText = (e) => (has(`err.${e?.code}`) ? t(`err.${e.code}`, { s: e?.body?.retry_after_s ?? '' }) : t('err.failed'));

function useAsync(fn, deps) {
  const [state, setState] = useState({ loading: true });
  const reload = () =>
    fn()
      .then((data) => setState({ data }))
      .catch((error) => setState({ error }));
  useEffect(() => {
    reload();
  }, deps);
  return [state, reload];
}

// ------------------------------------------------------------------------------------------ header menu

export function UserMenu() {
  const s = useSession();
  if (!s.loaded || s.offline) return null;
  if (!s.user) {
    return (
      <a class="user signin" href="#/login">
        {t('nav.signIn')}
      </a>
    );
  }
  return (
    <span class="user">
      {s.user.role !== 'learner' && <a href="#/family">{t('nav.family')}</a>}
      {s.user.role === 'admin' && (
        <a href="#/admin" id="site-admin-link" title={t('nav.siteAdmin')}>
          ⚙️<span class="wide-only"> {t('nav.siteAdmin')}</span>
        </a>
      )}
      <span class="who" title={s.user.username || ''}>
        {s.user.avatar ? `${s.user.avatar} ` : ''}
        {s.user.name}
      </span>
      <button
        class="ghost small"
        onClick={async () => {
          await logout();
          go('#/login');
        }}
      >
        {t('nav.signOut')}
      </button>
    </span>
  );
}

// ------------------------------------------------------------------------------------------ sign in

export function LoginPage() {
  const s = useSession();
  const [kid, setKid] = useState(null);
  if (!s.loaded) return <p class="muted">{t('content.loading')}</p>;
  if (s.offline) return <p class="notice warn">{t('err.network')}</p>;
  if (s.user) {
    return (
      <section class="card">
        <p>{t('login.already', { name: s.user.name })}</p>
        <a class="button primary" href={s.user.role === 'learner' ? '#/' : '#/family'}>
          {t('login.continue')} →
        </a>
      </section>
    );
  }
  return (
    <>
      <h2 class="page-title">{t('login.title')}</h2>
      {s.device ? (
        <section class="card kids">
          <h3>{t('login.kidsTitle')}</h3>
          {kid ? (
            <PinPad kid={kid} onBack={() => setKid(null)} />
          ) : s.device.learners.length ? (
            <div class="avatars">
              {s.device.learners.map((l) => (
                <button class="avatar-pick" onClick={() => setKid(l)} data-learner={l.id}>
                  <span class="big">{l.avatar}</span>
                  <span>{l.name}</span>
                </button>
              ))}
            </div>
          ) : (
            <p class="muted">{t('login.noKids')}</p>
          )}
        </section>
      ) : (
        <p class="notice">{t('login.kidsNeedDevice')}</p>
      )}
      <ParentLogin />
      <p class="muted small login-help">
        {t('login.noAccount')}
        <br />
        {t('login.kidsPin')}
      </p>
    </>
  );
}

function PinPad({ kid, onBack }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (value) => {
    setBusy(true);
    setError(null);
    try {
      await pinLogin(kid.id, value);
      go('#/');
    } catch (e) {
      setError(e);
      setPin('');
    } finally {
      setBusy(false);
    }
  };
  const press = (d) => {
    if (busy) return;
    const next = (pin + d).slice(0, 6);
    setPin(next);
  };
  return (
    <div class="pinpad">
      <p class="who-big">
        <span class="big">{kid.avatar}</span> {kid.name}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (pin.length >= 4) submit(pin);
        }}
      >
        <input
          class="pin"
          type="password"
          inputmode="numeric"
          autocomplete="off"
          maxlength={6}
          value={pin}
          aria-label={t('login.pin')}
          placeholder={t('login.pin')}
          onInput={(e) => setPin(e.currentTarget.value.replace(/\D/g, '').slice(0, 6))}
          autofocus
        />
        <div class="keys">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button type="button" onClick={() => press(d)}>
              {d}
            </button>
          ))}
          <button type="button" onClick={() => setPin(pin.slice(0, -1))} aria-label={t('login.erase')}>
            ⌫
          </button>
          <button type="button" onClick={() => press('0')}>
            0
          </button>
          <button type="submit" class="primary" disabled={busy || pin.length < 4} aria-label={t('login.go')}>
            ➜
          </button>
        </div>
      </form>
      {error && <p class="bad">{errText(error)}</p>}
      <button class="ghost" onClick={onBack}>
        ← {t('login.notMe')}
      </button>
    </div>
  );
}

function ParentLogin() {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const s = useSession();
  return (
    <details class="card parent-login" open={!s.device}>
      <summary>{t('login.parentTitle')}</summary>
      <form
        class="form"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          setBusy(true);
          setError(null);
          try {
            await login(String(f.get('username')), String(f.get('password')));
            go('#/family');
          } catch (err) {
            setError(err);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          {t('login.username')}
          <input name="username" autocomplete="username" required />
        </label>
        <label>
          {t('login.password')}
          <input name="password" type="password" autocomplete="current-password" required />
        </label>
        <button class="primary" disabled={busy}>
          {t('login.signIn')}
        </button>
        {error && <p class="bad">{errText(error)}</p>}
        <a href="#/forgot" id="forgot-link" class="small">
          {t('login.forgot')}
        </a>
      </form>
    </details>
  );
}

/** "Forgot your password?": a one-use link by email to a confirmed address; the answer never says if the account exists. */
export function ForgotPage() {
  const [state, setState] = useState({ busy: false, done: null, error: null });
  return (
    <>
      <h2 class="page-title">{t('forgot.title')}</h2>
      <section class="card" id="forgot">
        {state.done ? (
          state.done.mail_ready ? (
            <>
              <p class="ok">{t('forgot.sent')}</p>
              <p class="muted small">{t('forgot.noEmail')}</p>
            </>
          ) : (
            <p class="notice warn">{t('forgot.mailOff')}</p>
          )
        ) : (
          <form
            class="form"
            onSubmit={async (e) => {
              e.preventDefault();
              const login = String(new FormData(e.currentTarget).get('login') || '');
              setState({ busy: true, done: null, error: null });
              try {
                setState({ busy: false, done: await api('POST', 'password/forgot', { login }), error: null });
              } catch (err) {
                setState({ busy: false, done: null, error: err });
              }
            }}
          >
            <p>{t('forgot.body')}</p>
            <label>
              {t('forgot.login')}
              <input name="login" autocomplete="username" required maxlength={254} />
            </label>
            <button class="primary" disabled={state.busy}>
              {t('forgot.go')}
            </button>
            {state.error && <p class="bad">{errText(state.error)}</p>}
          </form>
        )}
        <p>
          <a href="#/login">← {t('forgot.back')}</a>
        </p>
      </section>
    </>
  );
}

// ------------------------------------------------------------------------------------------ invite / setup / reset

export function InvitePage({ token }) {
  const [inv] = useAsync(() => api('GET', `invite/${token}`), [token]);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  if (inv.loading) return <p class="muted">{t('content.loading')}</p>;
  if (inv.error) return <p class="notice warn">{errText(inv.error)}</p>;
  const reset = inv.data.kind === 'reset';
  return (
    <>
      <h2 class="page-title">{t(reset ? 'invite.resetTitle' : inv.data.kind === 'admin' ? 'invite.setupTitle' : 'invite.title')}</h2>
      <p>{t(reset ? 'invite.resetBody' : 'invite.body', { username: inv.data.username || '' })}</p>
      <form
        class="form card"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = Object.fromEntries(new FormData(e.currentTarget));
          if (f.password !== f.password2) return setError({ code: 'password_mismatch' });
          setBusy(true);
          setError(null);
          try {
            await acceptInvite(token, f);
            go('#/family');
          } catch (err) {
            setError(err);
          } finally {
            setBusy(false);
          }
        }}
      >
        {!reset && (
          <>
            <label>
              {t('invite.family')}
              <input name="family_name" required maxlength={40} placeholder={t('invite.familyHint')} />
            </label>
            <label>
              {t('invite.name')}
              <input name="name" maxlength={30} placeholder={t('invite.nameHint')} />
            </label>
            <label>
              {t('login.username')}
              <input name="username" autocomplete="username" required pattern="[A-Za-z0-9_.\-]{3,32}" />
              <small class="muted">{t('invite.usernameHint')}</small>
            </label>
          </>
        )}
        <label>
          {t('login.password')}
          <input name="password" type="password" autocomplete="new-password" required minlength={8} />
          <small class="muted">{t('invite.passwordHint')}</small>
        </label>
        <label>
          {t('invite.password2')}
          <input name="password2" type="password" autocomplete="new-password" required minlength={8} />
        </label>
        <button class="primary" disabled={busy}>
          {t(reset ? 'invite.resetGo' : 'invite.go')}
        </button>
        {error && <p class="bad">{errText(error)}</p>}
      </form>
    </>
  );
}

// ------------------------------------------------------------------------------------------ family page

const ago = (ms) => {
  if (!ms) return t('family.never');
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 60) return t('family.minAgo', { n: Math.max(1, m) });
  const h = Math.round(m / 60);
  if (h < 48) return t('family.hAgo', { n: h });
  return t('family.dAgo', { n: Math.round(h / 24) });
};

export function FamilyPage() {
  const s = useSession();
  const [fam, reload] = useAsync(() => api('GET', 'family'), [s.user?.id]);
  const [adding, setAdding] = useState(false);
  if (!s.loaded) return <p class="muted">{t('content.loading')}</p>;
  if (!s.user || s.user.role === 'learner') {
    return (
      <p class="notice">
        {t('family.signInFirst')} <a href="#/login">{t('nav.signIn')}</a>
      </p>
    );
  }
  if (fam.loading) return <p class="muted">{t('content.loading')}</p>;
  if (fam.error) return <p class="notice warn">{errText(fam.error)}</p>;
  const { family, learners, device_trusted, avatars } = fam.data;
  return (
    <>
      <h2 class="page-title">{t('family.title', { family: family.name })}</h2>
      <section class="learners">
        {learners.map((l) => (
          <a class="card learner" href={`#/family/${l.id}`} data-learner={l.id}>
            <span class="big">{l.avatar}</span>
            <div>
              <b>{l.name}</b>
              <p class="muted">
                {t('family.summary', { solved: l.solved, mastery: l.mastery })} · {ago(l.last)}
              </p>
            </div>
          </a>
        ))}
        {!learners.length && <p class="muted">{t('family.noKids')}</p>}
      </section>
      {adding ? (
        <LearnerForm
          avatars={avatars}
          onDone={() => {
            setAdding(false);
            reload();
          }}
        />
      ) : (
        <button class="primary" onClick={() => setAdding(true)}>
          ＋ {t('family.addKid')}
        </button>
      )}
      <section class="card">
        <h3>{t('family.deviceTitle')}</h3>
        <p class="muted">{t('family.deviceBody')}</p>
        <label class="toggle">
          <input
            type="checkbox"
            id="trust-device"
            checked={device_trusted}
            onChange={async (e) => {
              await setDeviceTrust(e.currentTarget.checked);
              reload();
            }}
          />
          {t('family.deviceToggle')}
        </label>
      </section>
      <FamilyAiCard />
      <EmailCard />
    </>
  );
}

/** Add a child, or edit one (learner given). */
function LearnerForm({ avatars, learner = null, onDone }) {
  const [avatar, setAvatar] = useState(learner?.avatar || avatars[0]);
  const [name, setName] = useState(learner?.name || '');
  const [grade, setGrade] = useState(learner?.grade ?? '');
  const [locale, setLoc] = useState(learner?.locale ?? '');
  const [aiOn, setAiOn] = useState(learner ? learner.ai_enabled !== false : true);
  const [aiCap, setAiCap] = useState(learner?.ai_daily_cap ?? '');
  const [khan, setKhan] = useState(learner?.khan_unit ?? '');
  const content = useContent();
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      class="form card"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.currentTarget));
        const body = { name, avatar, locale: locale || null, grade: grade ? Number(grade) : null, ai_enabled: aiOn, ai_daily_cap: aiCap === '' ? null : Number(aiCap), khan_unit: khan === '' ? null : Number(khan) };
        if (f.pin) body.pin = f.pin;
        setBusy(true);
        setError(null);
        try {
          if (learner) await api('PUT', `learners/${learner.id}`, body);
          else await api('POST', 'learners', body);
          onDone(true);
        } catch (err) {
          setError(err);
        } finally {
          setBusy(false);
        }
      }}
    >
      <h3>{learner ? t('family.editKid') : t('family.addKid')}</h3>
      <label>
        {t('family.kidName')}
        <input name="name" required maxlength={30} value={name} onInput={(e) => setName(e.currentTarget.value)} />
      </label>
      <fieldset class="avatar-choice">
        <legend>{t('family.avatar')}</legend>
        {avatars.map((a) => (
          <button type="button" class={a === avatar ? 'on' : ''} onClick={() => setAvatar(a)} aria-pressed={a === avatar}>
            {a}
          </button>
        ))}
      </fieldset>
      <label>
        {learner ? t('family.newPin') : t('family.pin')}
        <input name="pin" inputmode="numeric" pattern="\d{4,6}" required={!learner} maxlength={6} autocomplete="off" />
        <small class="muted">{t('family.pinHint')}</small>
      </label>
      <label>
        {t('family.grade')}
        <select name="grade" value={grade} onChange={(e) => setGrade(e.currentTarget.value)}>
          <option value="">—</option>
          {[3, 4, 5, 6, 7, 8, 9].map((g) => (
            <option value={g}>{g}</option>
          ))}
        </select>
      </label>
      <label>
        {t('family.language')}
        <select name="locale" value={locale} onChange={(e) => setLoc(e.currentTarget.value)}>
          <option value="">—</option>
          {Object.entries(LOCALES).map(([code, l]) => (
            <option value={code}>{l.name}</option>
          ))}
        </select>
      </label>
      <label>
        {t('family.khan')}
        <select name="khan_unit" value={khan} onChange={(e) => setKhan(e.currentTarget.value)}>
          <option value="">{t('family.khanNone')}</option>
          {Object.entries(content?.course?.units || {}).map(([n, title]) => (
            <option value={n}>{t('family.khanUnit', { n, title })}</option>
          ))}
        </select>
        <small class="muted">{t('family.khanHint')}</small>
      </label>
      <fieldset class="coach-settings">
        <legend>🤖 {t('family.coach')}</legend>
        <label class="toggle">
          <input type="checkbox" checked={aiOn} onChange={(e) => setAiOn(e.currentTarget.checked)} />
          {t('family.coachOn')}
        </label>
        {aiOn && (
          <label>
            {t('family.coachCap')}
            <input type="number" min="0" step="1" value={aiCap} placeholder={t('family.coachCapDefault')} onInput={(e) => setAiCap(e.currentTarget.value)} />
          </label>
        )}
        <small class="muted">{t('family.coachHint')}</small>
      </fieldset>
      <div class="row">
        <button class="primary" disabled={busy}>
          {t('family.save')}
        </button>
        <button type="button" onClick={() => onDone(false)}>
          {t('family.cancel')}
        </button>
      </div>
      {error && <p class="bad">{errText(error)}</p>}
    </form>
  );
}

/** Site admin page: invite another family, and every parent account with a reset link. */
export function AdminPanel() {
  const [link, setLink] = useState(null);
  const [reset, setReset] = useState(null); // {id, username, link} or {id, error}
  const s = useSession();
  const linkFor = (token) => new URL(`#/invite/${token}`, location.href.split('#')[0]).href;
  const [fams, reload] = useAsync(() => api('GET', 'admin/families'), []);
  return (
    <section class="card" id="admin-families">
      <h2>👪 {t('admin.site.families')}</h2>
      <SudoGate>
      <h3>{t('admin.title')}</h3>
      <p class="muted">{t('admin.body')}</p>
      <button
        onClick={async () => {
          try {
            const r = await api('POST', 'admin/invites');
            setLink(linkFor(r.token));
            reload();
          } catch (e) {
            setLink(null);
            setReset({ id: 'invite', error: errText(e) });
          }
        }}
      >
        {t('admin.invite')}
      </button>
      {reset?.id === 'invite' && <p class="bad">{t('admin.failed', { error: reset.error })}</p>}
      {link && (
        <p class="invite-link">
          <code>{link}</code>
          <small class="muted"> {t('admin.inviteNote')}</small>
        </p>
      )}
      {fams.data && (
        <>
          <h3>{t('admin.accounts')}</h3>
          <ul class="families" id="admin-accounts">
            {fams.data.families.map((f) => (
              <li>
                <strong>{f.name}</strong> · {t('admin.kids', { n: f.learners })}
                <ul class="accounts">
                  {(fams.data.accounts || [])
                    .filter((a) => a.family_id === f.id)
                    .map((a) => (
                      <li data-account={a.username}>
                        {a.username}
                        {a.id === s.user?.id ? ` (${t('admin.you')})` : ''} · <span class="muted small">{t(a.email ? 'admin.emailOk' : 'admin.noEmail')}</span>{' '}
                        <button
                          class="small reset-link"
                          onClick={async () => {
                            setReset(null);
                            try {
                              const r = await api('POST', `admin/users/${a.id}/reset`);
                              setReset({ id: a.id, username: r.username, link: linkFor(r.token) });
                            } catch (e) {
                              setReset({ id: a.id, error: errText(e) });
                            }
                          }}
                        >
                          {t('admin.resetLink')}
                        </button>
                        {reset?.id === a.id && reset.error && <p class="bad">{t('admin.failed', { error: reset.error })}</p>}
                        {reset?.id === a.id && reset.link && (
                          <p class="invite-link" id="reset-link">
                            {t('admin.resetFor', { username: reset.username })} <code>{reset.link}</code>
                            <small class="muted"> {t('admin.resetNote')}</small>
                          </p>
                        )}
                      </li>
                    ))}
                </ul>
              </li>
            ))}
          </ul>
        </>
      )}
      </SudoGate>
    </section>
  );
}

// ------------------------------------------------------------------------------------------ one child (parent view)

export function LearnerPage({ id }) {
  const data = useContent();
  const [res, reload] = useAsync(() => api('GET', `learners/${id}`), [id]);
  const [editing, setEditing] = useState(false);
  const [avatars, setAvatars] = useState(null);
  if (res.loading || !data) return <p class="muted">{t('content.loading')}</p>;
  if (res.error) return <p class="notice warn">{errText(res.error)}</p>;
  const { learner, progress, activity, tutor = [], challenges = [] } = res.data;
  const view = { ...progress, mode: 'learner' };
  const title = (cid) => pick(data.challenges[cid]?.title) || cid;

  return (
    <>
      <p class="crumbs">
        <a href="#/family">{t('nav.family')}</a> › {learner.name}
      </p>
      <div class="ch-head">
        <h2 class="page-title">
          {learner.avatar} {learner.name}
        </h2>
        <button
          class="ghost small"
          onClick={async () => {
            setAvatars((await api('GET', 'family')).avatars);
            setEditing(true);
          }}
        >
          ✎ {t('family.editKid')}
        </button>
      </div>
      <p class="muted">
        {t('family.summary', { solved: learner.solved, mastery: learner.mastery })} · {t('family.attempts', { n: activity.total.n })} · {ago(learner.last)}
      </p>
      {editing && avatars && (
        <LearnerForm
          avatars={avatars}
          learner={learner}
          onDone={(saved) => {
            setEditing(false);
            if (saved) reload();
          }}
        />
      )}

      <WeekSummary learnerId={learner.id} data={data} />

      <ChallengesCard learner={learner} data={data} progress={progress} challenges={challenges} />

      <div class="dash-grid">
        <StartingPoint learner={learner} data={data} />
        <UnitProgress data={data} states={progress.states} />
        <WorkOn data={data} states={progress.states} />
        <ActivityChart daily={activity.daily} />
      </div>
      <Mistakes data={data} states={progress.states} attempts={activity.attempts} />

      <SkillMap data={data} progress={view} readOnly title={t('family.mapOf', { name: learner.name })} />

      <section class="card">
        <h3>{t('family.levels')}</h3>
        {activity.levels.length ? (
          <ul class="levels-log">
            {groupLevels(activity.levels).map((g) => {
              const e = g[0];
              const names = g.map((x) => pick(data.kps.get(x.kp_id)?.title) || x.kp_id);
              return (
                <li>
                  <span class="muted">{new Date(e.created_at).toLocaleDateString()}</span>{' '}
                  {g.length === 1 ? <b>{names[0]}</b> : <b title={names.join(', ')}>{t('family.nSkills', { n: g.length })}</b>}{' '}
                  {e.from_level !== e.to_level && (
                    <>
                      <LevelBadge level={e.from_level} /> →{' '}
                    </>
                  )}
                  <LevelBadge level={e.to_level} /> <span class="muted">{t(`reason.${e.reason.rule}`, { p: Math.round((e.reason.p || 0) * 100), n: e.reason.successes })}</span>
                  {g.length > 1 && (
                    <details>
                      <summary class="muted">{t('family.whichSkills')}</summary>
                      {names.join(' · ')}
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p class="muted">{t('family.nothingYet')}</p>
        )}
      </section>

      <CoachLog tutor={tutor} title={title} on={learner.ai_enabled} />

      <section class="card">
        <h3>{t('family.recent')}</h3>
        {activity.attempts.length ? (
          <ul class="attempts">
            {activity.attempts.map((a) => (
              <li class={`att-${a.outcome}`}>
                <span class="mark">{a.outcome === 'solved' ? '✓' : a.outcome === 'revealed' ? '👀' : '✗'}</span>{' '}
                <a href={`#/c/${a.challenge_id}`}>{title(a.challenge_id)}</a> <span class="muted">{new Date(a.created_at).toLocaleString()}</span>
                {a.hints ? <span class="pill">{t('family.hints', { n: a.hints })}</span> : null}
                {a.source === 'import' ? <span class="pill">{t('family.imported')}</span> : null}
                {a.source === 'placement' ? <span class="pill">{t('family.warmup')}</span> : null}
                {a.total ? <span class="muted small"> {t('family.passed', { passed: a.passed ?? 0, total: a.total })}</span> : null}
                {a.error_type ? <code class="small"> {a.error_type}</code> : null}
                {a.tags.length > 0 && <div class="muted small">{a.tags.map((tag) => pick(data.misconceptions[tag]?.coach) || tag).join(' · ')}</div>}
                {a.code && (
                  <details>
                    <summary>{t('family.code')}</summary>
                    <pre class="code">{a.code}</pre>
                  </details>
                )}
                {a.choice && <div class="muted small">{t('family.chose', { choice: a.choice })}</div>}
              </li>
            ))}
          </ul>
        ) : (
          <p class="muted">{t('family.nothingYet')}</p>
        )}
      </section>
    </>
  );
}

/** A child's Coach conversations, grouped by challenge (newest first). */
function CoachLog({ tutor, title, on }) {
  const groups = [];
  for (const m of tutor) {
    const g = groups.at(-1);
    if (g && g.id === m.challenge_id) g.msgs.unshift(m);
    else groups.push({ id: m.challenge_id, at: m.created_at, msgs: [m] });
  }
  return (
    <section class="card coach-log">
      <h3>
        🤖 {t('family.coachLog')} {!on && <span class="pill">{t('family.coachOff')}</span>}
      </h3>
      {groups.length ? (
        groups.slice(0, 8).map((g) => (
          <details>
            <summary>
              <b>{title(g.id)}</b> <span class="muted">{new Date(g.at).toLocaleString()} · {t('family.coachMsgs', { n: g.msgs.filter((m) => m.role === 'kid').length })}</span>
            </summary>
            <ol class="thread">
              {g.msgs.map((m) => (
                <li class={`msg ${m.role} ${m.source}`}>
                  {m.role === 'coach' && m.source !== 'ai' && <span class="pill">{t(`family.src.${m.source}`)}</span>}
                  {m.source === 'blocked' ? <i class="muted">{t('coach.withheld')}</i> : <RichText text={m.content} />}
                  {m.model && <small class="muted"> · {m.model}</small>}
                </li>
              ))}
            </ol>
          </details>
        ))
      ) : (
        <p class="muted">{t('family.nothingYet')}</p>
      )}
    </section>
  );
}

/** Seeds (Khan unit, warm-up) move many skills at once: show one line per (time, reason, from, to), not one per skill. */
function groupLevels(levels) {
  const groups = [];
  for (const e of levels) {
    const last = groups.at(-1)?.[0];
    const seeded = e.reason.rule === 'khan' || e.reason.rule === 'placement';
    if (seeded && last && last.created_at === e.created_at && last.reason.rule === e.reason.rule && last.from_level === e.from_level && last.to_level === e.to_level) groups.at(-1).push(e);
    else groups.push([e]);
  }
  return groups;
}
