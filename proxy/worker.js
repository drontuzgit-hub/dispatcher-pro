// Прокси «Собутыльника» для Cloudflare Workers (упрощённая идея shamspias/cloudflare-llm-proxy).
// Ключ Anthropic хранится ТОЛЬКО в секрете Cloudflare: ANTHROPIC_API_KEY.
// Переменная ALLOWED_ORIGIN — адрес вашего сайта (например https://drontuzgit-hub.github.io).
// Вставляется в редактор Cloudflare целиком, сборка не нужна.

const MODELS = {
  fast: 'claude-haiku-5-5',   // простые реплики — дёшево и быстро
  smart: 'claude-sonnet-5-5', // юрист и душевные разговоры
};

function cors(origin, allowed) {
  const ok = !allowed || origin === allowed || allowed === '*';
  return {
    'Access-Control-Allow-Origin': ok ? (origin || '*') : 'null',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const headers = cors(origin, env.ALLOWED_ORIGIN);
    if (request.method === 'OPTIONS') return new Response(null, { headers });
    if (request.method === 'GET') return new Response(JSON.stringify({ ok: true, service: 'sobutylnik-proxy' }), { headers: { ...headers, 'Content-Type': 'application/json' } });
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers });
    if (env.ALLOWED_ORIGIN && env.ALLOWED_ORIGIN !== '*' && origin !== env.ALLOWED_ORIGIN) {
      return new Response('Forbidden origin', { status: 403, headers });
    }

    let body;
    try { body = await request.json(); } catch { return new Response('Bad JSON', { status: 400, headers }); }
    const tier = body.tier === 'smart' ? 'smart' : 'fast';
    const system = String(body.system || '').slice(0, 20000);
    const messages = Array.isArray(body.messages) ? body.messages.slice(-24) : [];
    if (!messages.length) return new Response('No messages', { status: 400, headers });
    // только роли user/assistant и текст — ничего лишнего наружу
    const clean = messages
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));

    const payload = {
      model: MODELS[tier],
      max_tokens: 1024,
      // Длинный системный промт (персонаж + стадии) кэшируется: повторные запросы дешевле в ~10–20 раз
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      messages: clean,
      output_config: { effort: tier === 'smart' ? 'medium' : 'low' },
    };
    const apiHeaders = {
      'content-type': 'application/json',
      'x-api-key': env.ANTHROPIC_API_KEY,
      'anthropic-version': '2026-10-21',
    };
    if (tier === 'smart') {
      // если сильная модель откажет — сервер сам повторит на запасной
      apiHeaders['anthropic-beta'] = 'server-side-fallback-2026-07-01';
      payload.fallbacks = 'default';
    }

    const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: apiHeaders, body: JSON.stringify(payload) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      return new Response(JSON.stringify({ error: (data.error && data.error.message) || 'upstream error', status: r.status }), { status: 502, headers: { ...headers, 'Content-Type': 'application/json' } });
    }
    if (data.stop_reason === 'refusal') {
      return new Response(JSON.stringify({ text: '', refusal: true }), { headers: { ...headers, 'Content-Type': 'application/json' } });
    }
    const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(' ').trim();
    return new Response(JSON.stringify({ text, model: data.model, usage: data.usage }), { headers: { ...headers, 'Content-Type': 'application/json' } });
  },
};
