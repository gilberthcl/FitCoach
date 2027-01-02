// src/ai/client.mjs
// Direct Anthropic Messages API client (ADR-0002: no proxy). Runs in the app's
// WebView with the user's own key. Differentiated, sanitized error states; the
// API key is NEVER placed in an error message, thrown object, or log.

export class AiError extends Error {
  constructor(kind, message) { super(message); this.name = 'AiError'; this.kind = kind; }
}

export const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
export const ANTHROPIC_VERSION = '2023-06-01';

/**
 * @param {object} o
 * @param {function|string} o.getKey  async () => key, or the key string
 * @param {string} o.model            Anthropic model id (configured, not hardcoded far away)
 * @param {function} [o.fetchImpl]    injectable fetch (tests)
 * @param {number} [o.timeoutMs]
 */
export function createClient({ getKey, model, fetchImpl, timeoutMs = 60000 } = {}) {
  const _fetch = fetchImpl || (globalThis.fetch ? globalThis.fetch.bind(globalThis) : null);
  if (!_fetch) throw new Error('createClient: no fetch available');
  if (!model) throw new Error('createClient: model is required');

  async function messages({ system, messages, max_tokens = 1024, tools, tool_choice } = {}) {
    const key = typeof getKey === 'function' ? await getKey() : getKey;
    if (!key) throw new AiError('no_key', 'No API key configured');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res;
    try {
      res = await _fetch(ANTHROPIC_URL, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'content-type': 'application/json',
          'x-api-key': key,
          'anthropic-version': ANTHROPIC_VERSION,
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify({
          model, system, messages, max_tokens,
          ...(tools ? { tools } : {}),
          ...(tool_choice ? { tool_choice } : {}),
        }),
      });
    } catch (e) {
      clearTimeout(timer);
      if (e && e.name === 'AbortError') throw new AiError('timeout', 'Request timed out');
      throw new AiError('network', 'Network error reaching Anthropic'); // no key, no raw cause
    }
    clearTimeout(timer);

    if (res.status === 401 || res.status === 403) throw new AiError('auth', 'Authentication failed (check your API key)');
    if (res.status === 429) throw new AiError('rate_limit', 'Rate limited by Anthropic; try again later');
    if (res.status >= 500) throw new AiError('server', `Anthropic server error (${res.status})`);
    if (!res.ok) throw new AiError('bad_response', `Unexpected status ${res.status}`);

    let json;
    try { json = await res.json(); }
    catch { throw new AiError('bad_response', 'Response body was not valid JSON'); }
    return json;
  }

  return { messages };
}

/** Pull the concatenated text out of a Messages API response. */
export function textOf(response) {
  const blocks = response?.content;
  if (!Array.isArray(blocks)) return '';
  return blocks.filter(b => b && b.type === 'text').map(b => b.text).join('');
}
