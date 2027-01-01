// "Ask Coach": the AI tutor chat on a challenge, for signed-in kids. The server decides everything (provider, limits,
// safety check, falling back to authored hints); this panel sends the question with what the kid sees on screen.
// A family with a home AI: the server prepares the request, this browser sends it to the home AI and hands the reply
// back to be checked; if the home AI can't be reached, the site answers instead.
import { useEffect, useRef, useState } from 'preact/hooks';
import { t, getLocale } from './i18n.js';
import { useSession, api } from './session.js';
import { homeChat } from './home-ai.js';

/** Text with `inline code` and ```blocks``` (rendered as text, never as HTML). */
export function RichText({ text }) {
  const parts = String(text).split(/```[a-zA-Z0-9]*\n?([\s\S]*?)```/g);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 ? (
          <pre class="code">{p.replace(/\n$/, '')}</pre>
        ) : (
          p.split(/`([^`\n]+)`/g).map((q, j) => (j % 2 ? <code>{q}</code> : q))
        ),
      )}
    </>
  );
}

const QUICK = ['stuck', 'error', 'idea'];

/**
 * @param {object} p
 * @param {object} p.ch the challenge
 * @param {() => object} p.context what to send: {code, choice, result, tags, hints_seen}
 * @param {() => void} p.onReply called after each reply (counts like a hint)
 */
export function CoachChat({ ch, context, onReply }) {
  const session = useSession();
  const learner = session.user?.role === 'learner';
  const [status, setStatus] = useState(null);
  const [thread, setThread] = useState([]);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const end = useRef(null);
  const homeDownUntil = useRef(0); // the home AI didn't answer: use the site's for a while

  useEffect(() => {
    if (!learner) return;
    let live = true;
    api('GET', `tutor/${ch.id}`)
      .then((r) => {
        if (!live) return;
        setStatus(r.status);
        setThread(r.thread);
        if (r.thread.length) setOpen(true);
      })
      .catch(() => live && setStatus({ available: false, reason: 'off' }));
    return () => {
      live = false;
    };
  }, [ch.id, learner]);

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'nearest' });
  }, [thread.length, busy]);

  if (!learner) {
    return session.loaded && !session.offline && !session.user ? <p class="muted coach-guest">🤖 {t('coach.signIn')}</p> : null;
  }
  if (!status || status.reason === 'off' || status.reason === 'off_for_kid') return null;

  const send = async (question) => {
    const q = question.trim();
    if (!q || busy) return;
    setBusy(true);
    setError(null);
    setThread((th) => [...th, { role: 'kid', content: q, source: 'kid', id: `local-${Date.now()}` }]);
    setText('');
    try {
      const body = { challenge_id: ch.id, question: q, locale: getLocale(), ...context() };
      const r = (status.home && Date.now() > homeDownUntil.current && (await askHome(body))) || (await api('POST', 'tutor', body));
      setThread((th) => [...th, { role: 'coach', content: r.reply, source: r.source, reason: r.reason, tier: r.tier, id: `local-${Date.now()}-c` }]);
      if (r.source === 'ai') setStatus((s) => ({ ...s, remaining: r.remaining, available: r.remaining > 0 || s.available }));
      else if (r.reason === 'daily_limit' || r.reason === 'budget') setStatus({ available: false, reason: r.reason });
      onReply?.(r);
    } catch (e) {
      setError(e.code === 'slow_down' ? 'slowDown' : 'failed');
    } finally {
      setBusy(false);
    }
  };

  /** Ask the family's home AI through this browser; null (so the site answers) when it can't be reached. */
  async function askHome(body) {
    let prep;
    try {
      prep = await api('POST', 'tutor/home', body);
    } catch (e) {
      if (e.code === 'slow_down') throw e;
      return null; // no home AI after all (settings changed): the site answers
    }
    try {
      let req = { system: prep.system, messages: prep.messages };
      for (let round = 0; round < 2; round++) {
        const t0 = Date.now();
        const out = await homeChat(prep.base_url, prep.model, req);
        const fin = await api('POST', 'tutor/home/reply', { token: prep.token, text: out.text, model: out.model, input_tokens: out.input_tokens, output_tokens: out.output_tokens, latency_ms: Date.now() - t0 });
        if (!fin.retry) return fin;
        req = fin.retry;
      }
    } catch (e) {
      if (e.code && !['mixed', 'unreachable', 'timeout', 'bad_model', 'http', 'bad_response', 'expired'].includes(e.code)) throw e;
      homeDownUntil.current = Date.now() + 5 * 60000;
    }
    return null;
  }

  return (
    <section class={`coach-chat ${open ? 'open' : ''}`} aria-label={t('coach.title')}>
      {!open ? (
        <button class="ask-coach" onClick={() => setOpen(true)}>
          🤖 {t('coach.ask')}
        </button>
      ) : (
        <>
          <div class="coach-chat-head">
            <b>🤖 {t('coach.title')}</b>
            {status.available && status.remaining != null && status.remaining <= 5 && <span class="muted">{t('coach.left', { n: status.remaining })}</span>}
          </div>
          <ol class="thread" aria-live="polite">
            {thread.length === 0 && <li class="msg coach intro">{t('coach.intro')}</li>}
            {thread.map((m) => (
              <li class={`msg ${m.role} ${m.source}`} key={m.id}>
                {m.role === 'coach' && m.source === 'hint' && <span class="pill">{t(m.reason === 'busy' ? 'coach.busyHint' : 'coach.fromHints')}</span>}
                {m.role === 'coach' && m.source === 'ai' && m.tier === 'basic' && (
                  <span class="pill basic" title={t('coach.basicTitle')}>
                    {t('coach.basicTag')}
                  </span>
                )}
                {m.role === 'coach' && m.source === 'blocked' ? <i class="muted">{t('coach.withheld')}</i> : <RichText text={m.content} />}
              </li>
            ))}
            {busy && <li class="msg coach thinking">{t('coach.thinking')}</li>}
            <li ref={end} aria-hidden="true" class="end" />
          </ol>
          {status.available ? (
            <>
              <div class="quick">
                {QUICK.map((k) => (
                  <button class="small" disabled={busy} onClick={() => send(t(`coach.quick.${k}`))}>
                    {t(`coach.quick.${k}`)}
                  </button>
                ))}
              </div>
              <form
                class="coach-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  send(text);
                }}
              >
                <input value={text} maxlength={300} placeholder={t('coach.placeholder')} aria-label={t('coach.placeholder')} onInput={(e) => setText(e.currentTarget.value)} disabled={busy} />
                <button class="primary" disabled={busy || !text.trim()}>
                  {t('coach.send')}
                </button>
              </form>
            </>
          ) : (
            <p class="notice">{t(status.reason === 'budget' ? 'coach.budget' : 'coach.tired')}</p>
          )}
          {error && <p class="bad">{t(`coach.${error}`)}</p>}
        </>
      )}
    </section>
  );
}

/** What a test run looked like, for the tutor: counts, the first failing visible test, the first error. */
export function summarizeResults(res, tests) {
  if (!res) return null;
  const fail = res.results?.find((r) => !r.passed && !r.not_run && tests[r.i]?.visible);
  const err = res.compile_error || res.results?.find((r) => r.error)?.error || null;
  return {
    passed: res.passed,
    total: res.total,
    compile_error: res.compile_error || null,
    error: res.compile_error ? null : err,
    first_fail: fail
      ? {
          kind: fail.kind === 'call' ? 'call' : 'stdio',
          input: String(fail.input ?? ''),
          expected: fail.kind === 'call' ? `${fail.expected} (${fail.expected_type})` : String(fail.expected ?? ''),
          got: fail.error ? `${fail.error.type}: ${fail.error.message}` : fail.kind === 'call' ? `${fail.actual} (${fail.actual_type})` : String(fail.actual ?? ''),
        }
      : null,
  };
}
