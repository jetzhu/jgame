// "Confirm it's you": the admin types their password again before changing site settings, inviting a family or making
// a reset link. After that, this browser may make such changes for 10 minutes (the server keeps the time).
import { useEffect, useState } from 'preact/hooks';
import { t, has } from './i18n.js';
import { api } from './session.js';

const errText = (e) => (has(`err.${e?.code}`) ? t(`err.${e.code}`, { s: e?.body?.retry_after_s ?? '' }) : t('err.failed'));

export function SudoGate({ children }) {
  const [until, setUntil] = useState(null); // null: still asking the server
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api('GET', 'me/sudo')
      .then((r) => setUntil(r.until))
      .catch(() => setUntil(0));
  }, []);
  if (until === null) return <p class="muted">{t('content.loading')}</p>;
  if (until > Date.now()) return <>{children}</>;
  return (
    <section class="card sudo" id="sudo">
      <h3>🔒 {t('sudo.title')}</h3>
      <p class="muted">{t('sudo.body')}</p>
      <form
        class="form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            const r = await api('POST', 'me/sudo', { password: String(new FormData(e.currentTarget).get('password') || '') });
            setUntil(r.until);
          } catch (err) {
            setError(err);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          {t('sudo.password')}
          <input type="password" name="password" id="sudo-password" autocomplete="current-password" required />
        </label>
        <button class="primary" disabled={busy}>
          {t('sudo.go')}
        </button>
        {error && <p class="bad">{errText(error)}</p>}
      </form>
    </section>
  );
}
