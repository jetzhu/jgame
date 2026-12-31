// Talking to a family's home AI from the kid's browser: an OpenAI-compatible server (Ollama, LM Studio, llama.cpp)
// on the same computer (http://localhost works from this https page) or on the home network over https. The server
// can't reach a home network, so the browser sends the request the server prepared and hands the reply back to be
// checked. Errors carry a short code: unreachable (not running, blocked by CORS, or http on another computer),
// timeout, bad_model, http, bad_response.

const fail = (code, detail = '') => Object.assign(new Error(detail || code), { code });

/** One chat completion. @returns {Promise<{text, model, input_tokens, output_tokens}>} */
export async function homeChat(baseUrl, model, { system, messages }, timeoutMs = 90000) {
  const url = `${String(baseUrl || '').replace(/\/+$/, '')}/chat/completions`;
  if (!/^https?:\/\//.test(url)) throw fail('unreachable');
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
