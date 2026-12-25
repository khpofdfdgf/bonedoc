'use strict';
// Phần thuần của mô-đun AI: chuẩn hóa tiếng Việt, chia tài liệu, che định danh, đổi tin nhắn cho từng nhà cung cấp.
const crypto = require('node:crypto');

const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
const words = (s) => fold(s).match(/[a-z0-9]+/g) || [];
const oneLine = (s, n = 1000) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// Chia tài liệu thành đoạn vừa cho ngữ cảnh; giữ phần chồng để câu không bị cắt mất nghĩa.
function chunk(text, max = 1200, overlap = 160) {
  const clean = String(text ?? '').replace(/\r\n/g, '\n').trim();
  if (!clean) return [];
  const out = [];
  let i = 0;
  while (i < clean.length) {
    let end = Math.min(clean.length, i + max);
    if (end < clean.length) {
      const cut = clean.lastIndexOf('\n', end);
      if (cut > i + max * 0.5) end = cut;
      else {
        const dot = clean.lastIndexOf('. ', end);
        if (dot > i + max * 0.5) end = dot + 1;
      }
    }
    out.push(clean.slice(i, end).trim());
    if (end >= clean.length) break;
    i = Math.max(i + 1, end - overlap);
  }
  return out.filter(Boolean);
}

// Che dữ liệu dễ nhận diện người bệnh trước khi gửi nhà cung cấp AI / tìm internet.
// Tên riêng không che được bằng biểu thức; nơi gọi phải tự bỏ họ tên, địa chỉ, mã bệnh nhân.
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE_RE = /(?<!\d)(?:\+?84|0)\d{8,10}(?!\d)/g;
const LONG_NUM_RE = /(?<!\d)\d{6,}(?!\d)/g;
const DATE_RE = /(?<!\d)(?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4})(?!\d)/g;
function redact(s) {
  return String(s ?? '')
    .replace(EMAIL_RE, '[email]').replace(PHONE_RE, '[số điện thoại]').replace(LONG_NUM_RE, '[số]')
    .replace(DATE_RE, '[ngày]');
}
function redactQuery(s) {
  const q = redact(oneLine(s, 300));
  return q.length > 200 ? q.slice(0, 200) : q;
}
const hasDirectId = (s) => {
  EMAIL_RE.lastIndex = 0; PHONE_RE.lastIndex = 0;
  return EMAIL_RE.test(String(s ?? '')) || PHONE_RE.test(String(s ?? ''));
};

// URL công khai cho web_search/fetch: chặn localhost, IP riêng, credential, scheme lạ (chống SSRF).
function publicUrl(raw) {
  let u;
  try { u = new URL(String(raw)); } catch { return null; }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return null;
  const h = u.hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h === '::1' || h === '[::1]') return null;
  if (h.includes(':')) {
    const x = h.replace(/^\[|\]$/g, '');
    if (x === '::' || x === '::1' || x.startsWith('fc') || x.startsWith('fd') || x.startsWith('fe80')) return null;
    if (x.startsWith('::ffff:')) {
      const v4 = x.slice(7);
      if (/^\d+\.\d+\.\d+\.\d+$/.test(v4)) {
        const p = v4.split('.').map(Number);
        if (p[0] === 10 || p[0] === 127 || p[0] === 0 || (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || p[0] >= 224) return null;
      }
    }
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
    const p = h.split('.').map(Number);
    if (p[0] === 10 || p[0] === 127 || p[0] === 0 || (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || p[0] >= 224) return null;
  }
  return u;
}
function stripHtml(html, max = 12000) {
  return String(html ?? '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ').trim().slice(0, max);
}

const PROVIDERS = {
  gemini: { label: 'Google Gemini', model: 'gemini-3.5-flash-lite', base: 'https://generativelanguage.googleapis.com/v1beta' },
  groq: { label: 'Groq', model: 'llama-3.3-70b-versatile', base: 'https://api.groq.com/openai/v1' },
  openai: { label: 'OpenAI (ChatGPT)', model: 'gpt-4o-mini', base: 'https://api.openai.com/v1' },
  xai: { label: 'xAI (Grok)', model: 'grok-3-mini', base: 'https://api.x.ai/v1' },
  mock: { label: 'Mô phỏng (không gửi ra ngoài)', model: 'mock', base: '' },
};
const ENV_KEY = { gemini: 'GEMINI_API_KEY', groq: 'GROQ_API_KEY', openai: 'OPENAI_API_KEY', xai: 'XAI_API_KEY' };

function tokenHash(token) { return crypto.createHash('sha256').update(String(token)).digest('hex'); }
function bearer(header) {
  const m = /^Bearer\s+(.+)$/i.exec(String(header || '').trim());
  return m ? m[1].trim() : '';
}

module.exports = { fold, words, oneLine, chunk, redact, redactQuery, hasDirectId, publicUrl, stripHtml, PROVIDERS, ENV_KEY, tokenHash, bearer };