'use strict';
// Gọi nhà cung cấp AI bằng fetch có sẵn: Gemini (generateContent) và OpenAI-compatible (ChatGPT, Groq, xAI/Grok).
// Xoay vòng các khóa đã lưu (mã hóa) + khóa biến môi trường; khóa lỗi 429/5xx nghỉ một lúc rồi thử khóa khác.
const L = require('./lib');

const COOLDOWN_MS = 60_000;

function createProviders({ pdb, PC, log = () => {}, env = process.env }) {
  let cursor = 0;
  const cool = new Map();

  function configs() {
    const out = [];
    for (const [provider, envName] of Object.entries(L.ENV_KEY)) {
      const key = String(env[envName] || '').trim();
      if (!key) continue;
      const model = String(env['AI_' + provider.toUpperCase() + '_MODEL'] || L.PROVIDERS[provider].model);
      out.push({ id: 'env:' + provider, provider, key, model, base: L.PROVIDERS[provider].base, label: provider + ' (env)' });
    }
    for (const r of pdb.all('SELECT * FROM ai_providers WHERE enabled = 1 ORDER BY id')) {
      let key = '';
      try { key = r.api_key_enc ? PC.decrypt(r.api_key_enc) : ''; } catch { continue; }
      if (!key && r.provider !== 'mock') continue;
      out.push({ id: 'db:' + r.id, provider: r.provider, key, model: r.model || L.PROVIDERS[r.provider]?.model, base: r.base_url || L.PROVIDERS[r.provider]?.base || '', label: r.label || r.provider });
    }
    return out;
  }

  const live = () => configs().some((c) => c.provider !== 'mock');
  const status = () => configs().map((c) => ({ id: c.id, provider: c.provider, label: c.label, model: c.model, has_key: !!c.key, base: c.base, ready: c.provider === 'mock' || !!c.key }));

  function pick() {
    const all = configs();
    if (!all.length) { const e = new Error('Chưa cấu hình nhà cung cấp AI. Vào /platform > AI & RAG để thêm khóa.'); e.status = 503; throw e; }
    const now = Date.now();
    for (let i = 0; i < all.length; i++) {
      const c = all[(cursor + i) % all.length];
      if ((cool.get(c.id) || 0) <= now) { cursor = (cursor + i + 1) % all.length; return c; }
    }
    cursor = (cursor + 1) % all.length;
    return all[cursor];
  }

  function baseUrl(c) {
    if (c.provider === 'mock') return '';
    const raw = c.base || L.PROVIDERS[c.provider]?.base || '';
    let u;
    try { u = new URL(raw); } catch { const e = new Error('Địa chỉ nhà cung cấp AI không hợp lệ'); e.status = 400; throw e; }
    if (u.username || u.password) { const e = new Error('Địa chỉ nhà cung cấp không được chứa tài khoản'); e.status = 400; throw e; }
    const local = ['127.0.0.1', 'localhost', '::1'].includes(u.hostname) || /^(10|127)\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\./.test(u.hostname);
    if (local && !(env.AI_ALLOW_LOCAL === '1' && env.NODE_ENV !== 'production')) { const e = new Error('Nhà cung cấp AI cục bộ chỉ dùng khi AI_ALLOW_LOCAL=1 và không chạy thật'); e.status = 400; throw e; }
    if (u.protocol !== 'https:' && !local) { const e = new Error('Nhà cung cấp AI cần https'); e.status = 400; throw e; }
    return raw.replace(/\/+$/, '');
  }

  async function call(c, { messages, system, tools, temperature = 0.2, maxTokens = 1200 }) {
    if (c.provider === 'mock') return mockCall(messages, tools);
    const base = baseUrl(c);
    if (c.provider === 'gemini') return geminiCall(c, base, { messages, system, tools, temperature, maxTokens });
    return openAiCall(c, base, { messages, system, tools, temperature, maxTokens });
  }

  async function complete(opts = {}) {
    const all = configs();
    if (!all.length) { const e = new Error('Chưa cấu hình nhà cung cấp AI. Vào /platform > AI & RAG để thêm khóa.'); e.status = 503; throw e; }
    const errors = [];
    for (let attempt = 0; attempt < all.length; attempt++) {
      const c = pick();
      try {
        const r = await call(c, opts);
        return { ...r, provider: c.provider, model: c.model, provider_label: c.label };
      } catch (e) {
        errors.push(`${c.provider}: ${e.message}`);
        cool.set(c.id, Date.now() + COOLDOWN_MS);
      }
    }
    const e = new Error('Mọi nhà cung cấp AI đều lỗi: ' + errors.join('; ')); e.status = 502; throw e;
  }

  return { live, status, configs, complete, pick };
}

async function postJson(url, { headers = {}, body, timeoutMs = 45000 }) {
  let res;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) { const x = new Error('Không gọi được nhà cung cấp AI: ' + e.message); x.retry = true; throw x; }
  const raw = (await res.text()).slice(0, 200000);
  let j = {}; try { j = JSON.parse(raw); } catch { /* không phải JSON */ }
  if (!res.ok) {
    const msg = j.error?.message || j.error?.status || raw.slice(0, 300) || `HTTP ${res.status}`;
    const e = new Error(`AI ${res.status}: ${String(msg).slice(0, 300)}`);
    e.status = res.status; e.retry = res.status === 429 || res.status >= 500;
    throw e;
  }
  return j;
}

function toolDefs(tools) {
  return (tools || []).map((t) => ({ type: 'function', function: { name: t.name, description: t.description || '', parameters: t.parameters || { type: 'object', properties: {} } } }));
}

async function openAiCall(c, base, { messages, system, tools, temperature, maxTokens }) {
  const msgs = [];
  if (system) msgs.push({ role: 'system', content: system });
  for (const m of messages) {
    if (m.role === 'tool') { msgs.push({ role: 'tool', tool_call_id: m.tool_call_id, content: String(m.content ?? '') }); continue; }
    if (m.role === 'assistant' && m.tool_calls?.length) {
      msgs.push({ role: 'assistant', content: m.content || '', tool_calls: m.tool_calls.map((t) => ({ id: t.id, type: 'function', function: { name: t.name, arguments: JSON.stringify(t.args || {}) } })) });
      continue;
    }
    msgs.push({ role: m.role, content: String(m.content ?? '') });
  }
  const body = { model: c.model, messages: msgs, temperature, max_tokens: maxTokens };
  if (tools?.length) { body.tools = toolDefs(tools); body.tool_choice = 'auto'; }
  const j = await postJson(base + '/chat/completions', { headers: { Authorization: 'Bearer ' + c.key }, body });
  const msg = j.choices?.[0]?.message || {};
  const calls = (msg.tool_calls || []).map((t, i) => {
    let args = {}; try { args = JSON.parse(t.function?.arguments || '{}'); } catch { args = {}; }
    return { id: t.id || 'call_' + i, name: t.function?.name, args };
  }).filter((t) => t.name);
  return { text: String(msg.content || ''), toolCalls: calls, usage: { input: j.usage?.prompt_tokens || 0, output: j.usage?.completion_tokens || 0 } };
}

function geminiContents(messages) {
  const contents = [];
  for (const m of messages) {
    if (m.role === 'system') continue;
    if (m.role === 'tool') {
      contents.push({ role: 'user', parts: [{ functionResponse: { name: m.name || 'tool', response: safeJson(m.content) } }] });
      continue;
    }
    if (m.role === 'assistant') {
      const parts = [];
      if (m.content) parts.push({ text: String(m.content) });
      for (const t of m.tool_calls || []) {
        const part = { functionCall: { name: t.name, args: t.args || {} } };
        const sig = t.thought_signature ?? t.thoughtSignature;
        if (sig) part.thoughtSignature = sig;
        if (t.thought !== undefined) part.thought = t.thought;
        parts.push(part);
      }
      if (parts.length) contents.push({ role: 'model', parts });
      continue;
    }
    contents.push({ role: 'user', parts: [{ text: String(m.content ?? '') }] });
  }
  return contents;
}
function safeJson(s) { try { const v = typeof s === 'string' ? JSON.parse(s) : (s || {}); return v && typeof v === 'object' && !Array.isArray(v) ? v : { result: v }; } catch { return { result: String(s) }; } }

async function geminiCall(c, base, { messages, system, tools, temperature, maxTokens }) {
  const body = {
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    contents: geminiContents(messages),
    generationConfig: { temperature, maxOutputTokens: maxTokens },
  };
  if (tools?.length) body.tools = [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description || '', parameters: t.parameters || { type: 'object', properties: {} } })) }];
  const url = `${base}/models/${encodeURIComponent(c.model)}:generateContent?key=${encodeURIComponent(c.key)}`;
  const j = await postJson(url, { body });
  const parts = j.candidates?.[0]?.content?.parts || [];
  const text = parts.filter((p) => p.text).map((p) => p.text).join('');
  const calls = [];
  for (const p of parts) {
    if (p.functionCall?.name) {
      calls.push({
        id: 'g' + Date.now() + '_' + calls.length,
        name: p.functionCall.name,
        args: p.functionCall.args || {},
        thought_signature: p.thoughtSignature ?? p.thought_signature ?? p.functionCall.thoughtSignature ?? p.functionCall.thought_signature ?? null,
        thought: p.thought,
      });
    }
  }
  return { text, toolCalls: calls, usage: { input: j.usageMetadata?.promptTokenCount || 0, output: j.usageMetadata?.candidatesTokenCount || 0 } };
}

// Nhà cung cấp mô phỏng cho kiểm thử và chế độ chưa có khóa. Nếu câu cuối có "TOOL:tên {json}" thì gọi công cụ.
function mockCall(messages, tools) {
  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  const last = messages[messages.length - 1];
  const text = String(lastUser?.content || '');
  const m = /TOOL:([a-z_][a-z0-9_]*)(\s+(\{[\s\S]*\}))?/i.exec(text);
  if (m && last?.role !== 'tool' && (tools || []).some((t) => t.name === m[1])) {
    let args = {}; try { args = m[2] ? JSON.parse(m[2]) : {}; } catch { args = {}; }
    return { text: '', toolCalls: [{ id: 'mock_' + m[1], name: m[1], args }], usage: { input: 1, output: 1 } };
  }
  const tool = [...messages].reverse().find((x) => x.role === 'tool');
  const answer = tool ? `Kết quả công cụ: ${String(tool.content).slice(0, 1200)}` : `Trợ lý mô phỏng: ${text.slice(0, 500) || 'Xin chào.'}`;
  return { text: answer, toolCalls: [], usage: { input: 1, output: 1 } };
}

module.exports = { createProviders };