// Talking to a family's home AI from the kid's browser: an OpenAI-compatible server (Ollama, LM Studio, llama.cpp)
// on the same computer (http://localhost works from this https page) or on the home network over https. The server
// can't reach a home network, so the browser sends the request the server prepared and hands the reply back to be
// checked. Errors carry a short code: mixed (http to another computer from this https page: the browser blocks it),
// unreachable (not running, or blocked by CORS), timeout, bad_model, http, bad_response.

const fail = (code, detail = '') => Object.assign(new Error(detail || code), { code });

/**
 * What's wrong with a home AI address before trying it: 'invalid', 'mixed' (http, not this computer, from an https
 * page: browsers block that), or null. pageProtocol is the page's, passed in for tests.
 */
export function homeUrlProblem(baseUrl, pageProtocol = globalThis.location?.protocol || 'https:') {
  let u;
  try {
    u = new URL(String(baseUrl || ''));
  } catch {
    return 'invalid';
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return 'invalid';
  const host = u.hostname.toLowerCase();
  const local = host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' || /^127\./.test(host);
  return pageProtocol === 'https:' && u.protocol === 'http:' && !local ? 'mixed' : null;
}

/** One chat completion. @returns {Promise<{text, model, input_tokens, output_tokens}>} */
export async function homeChat(baseUrl, model, { system, messages }, timeoutMs = 90000) {
  const url = `${String(baseUrl || '').replace(/\/+$/, '')}/chat/completions`;
  const problem = homeUrlProblem(baseUrl);
  if (problem) throw fail(problem === 'mixed' ? 'mixed' : 'unreachable');
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages: [{ role: 'system', content: system }, ...messages], max_tokens: 2000, stream: false }),
      signal: AbortSignal.timeout(timeoutMs),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
  } catch (e) {
    throw fail(e?.name === 'TimeoutError' ? 'timeout' : 'unreachable', String(e?.message || e));
  }
  if (res.status === 404) throw fail('bad_model');
  if (!res.ok) throw fail('http', String(res.status));
  const d = await res.json().catch(() => null);
  const text = d?.choices?.[0]?.message?.content;
  if (typeof text !== 'string') throw fail('bad_response');
  return { text, model: d.model || model, input_tokens: d.usage?.prompt_tokens ?? null, output_tokens: d.usage?.completion_tokens ?? null };
}
