// Hàng chờ tải ảnh CĐHA khi mất mạng (app đối tác /m). Riêng với hộp thư đi (lib/outbox.js) vì tệp lớn và có giao thức tải theo phần.
//   uploadFile(it, { blob, onPart, sem })  tải một tệp: POST /files (kèm client_key) -> PUT các phần còn thiếu -> POST complete.
//       client_key là khóa chống trùng: gửi lại (mất phản hồi, mở lại app) máy chủ trả đúng tệp cũ + danh sách phần đã nhận, không tạo bản trùng.
//   enqueue({ orderId, orderCode, file, name, kind, clientKey })  giữ tệp trên máy khi mất mạng; ném Error(tiếng Việt) khi vượt giới hạn.
//   useUpq(orderId) -> { items: [{ id, name, size, kind, status, error }], offline, needLogin, flush, discard(id) }
//   clearAll()  xóa MỌI tệp chờ trên máy (gọi khi đăng xuất). Đổi người đăng nhập trên máy dùng chung cũng xóa việc của người trước.
// Lưu: IndexedDB 'bonedoc-imgq'. Nội dung tệp mã hóa AES-GCM bằng khóa WebCrypto KHÔNG TRÍCH XUẤT được (lưu trong IndexedDB);
// mỗi việc gắn userId + phòng khám, chỉ gửi khi /api/me xác nhận đúng người đó. Logic thuần: upq-core.js.
import { useSyncExternalStore } from 'react';
import { raw } from '../../lib/api.js';
import { toast } from '../../ui/toast.js';
import * as core from './upq-core.js';

const PART = 1048576;
const DB_NAME = 'bonedoc-imgq';
const S = { who: null, items: [], active: new Set(), running: false, needLogin: false, netFail: false, snap: null, timers: false, memId: 0, doneFns: new Set(), seen: null };
const listeners = new Set();
const emit = () => { S.snap = null; listeners.forEach((f) => { try { f(); } catch { /* người nghe lỗi */ } }); };

let dbp = null;
const open = () => (dbp ||= new Promise((resolve, reject) => {
  if (typeof indexedDB === 'undefined') return reject(new Error('Không có IndexedDB'));
  const r = indexedDB.open(DB_NAME, 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('items', { keyPath: 'id', autoIncrement: true }); r.result.createObjectStore('keys'); };
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => { dbp = null; reject(r.error); };
}));
async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    let req;
    try { req = fn(t.objectStore(store)); } catch (e) { reject(e); return; }
    t.oncomplete = () => resolve(req && 'result' in req ? req.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}
const idbAll = () => tx('items', 'readonly', (s) => s.getAll());
const idbPut = (item) => tx('items', 'readwrite', (s) => s.put(item));
const idbAdd = (item) => tx('items', 'readwrite', (s) => s.add(item));
const idbDel = (id) => tx('items', 'readwrite', (s) => s.delete(id));

async function cryptoKey() {
  const get = () => tx('keys', 'readonly', (s) => s.get('main'));
  const k = await get();
  if (k) return k;
  const nk = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);   // extractable = false
  try { await tx('keys', 'readwrite', (s) => s.add(nk, 'main')); } catch { /* tab khác tạo trước */ }
  return (await get()) || nk;
}
async function seal(buf) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return { iv, data: await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cryptoKey(), buf) };
}
const unseal = async (b) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.iv }, await cryptoKey(), b.data);

async function reload() {
  try { const rows = await idbAll(); S.items = [...rows, ...S.items.filter((x) => x.id < 0)]; } catch { /* giữ bộ nhớ */ }
}
async function patchItem(it, patch) { Object.assign(it, patch); if (it.id > 0) { try { await idbPut(it); } catch { /* bộ nhớ vẫn đúng */ } } }
async function removeItem(it) { S.items = S.items.filter((x) => x.id !== it.id); if (it.id > 0) { try { await idbDel(it.id); } catch { /* bỏ qua */ } } }

// ---------- Giao thức tải một tệp ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fatal = (st) => st >= 400 && st < 500 && st !== 429 && st !== 408;
const b64 = (blob) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] || ''); fr.onerror = () => rej(new Error('Không đọc được tệp')); fr.readAsDataURL(blob); });
const failOf = (r, d) => { const e = new Error(r?.data?.error || d || `Lỗi ${r?.status}`); e.status = r?.status; e.data = r?.data; return e; };
export const isNetworkError = (e) => !!e && !e.status && (e.name === 'TypeError' || e.network === true || (typeof navigator !== 'undefined' && navigator.onLine === false));

// it: { orderId, name, size, kind, clientKey }. Trả { file, warning }. Ném Error (có .status khi máy chủ từ chối; không có .status = lỗi mạng).
export async function uploadFile(it, { blob, onPart = () => {}, sem = (fn) => fn() } = {}) {
  const base = '/api/imaging/ptl';
  const i = await raw(`${base}/orders/${it.orderId}/files`, 'POST', { name: it.name, size: it.size, kind: it.kind, client_key: it.clientKey });
  if (!i.ok) throw failOf(i);
  if (i.data.status === 'ready') { onPart(it.size); return { file: i.data.file, warning: null, duplicate: true }; }   // lần trước đã xong, chỉ mất phản hồi
  const { id: fileId, parts } = i.data;
  const have = new Set(i.data.have || []);
  const sendPart = async (n) => {
    const data = await b64(blob.slice(n * PART, Math.min(it.size, (n + 1) * PART)));
    let last;
    for (let a = 0; a < 3; a++) {
      try {
        const r = await raw(`${base}/files/${fileId}/parts/${n}`, 'PUT', { data });
        if (r.ok) return;
        last = failOf(r);
        if (fatal(r.status)) throw last;
      } catch (e) { last = e; if (e.status && fatal(e.status)) throw e; }
      await sleep(500 * 2 ** a);
    }
    throw last;
  };
  let todo = core.missingParts(parts, [...have]);
  for (let round = 0; round < 3; round++) {
    await Promise.all(todo.map((n) => sem(async () => { await sendPart(n); have.add(n); onPart(Math.min(it.size, have.size * PART)); })));
    const c = await raw(`${base}/files/${fileId}/complete`, 'POST', {});
    if (c.ok) return { file: c.data.file, warning: c.data.warning || null };
    if (c.status === 409 && Array.isArray(c.data?.missing) && c.data.missing.length) { todo = c.data.missing; todo.forEach((n) => have.delete(n)); continue; }
    throw failOf(c);
  }
  throw new Error('Máy chủ vẫn báo thiếu phần sau 3 lần gửi, hãy thử lại');
}

// ---------- Danh tính (người + phòng khám) ----------
async function ensureWho() {
  if (S.who) return S.who;
  try { const w = await tx('keys', 'readonly', (s) => s.get('who')); if (w) S.who = w; } catch { /* không có IndexedDB */ }
  try {
    const r = await raw('/api/me', 'GET');
    if (r.ok && r.data?.user?.id != null) {
      const who = { userId: r.data.user.id, clinic: r.data.tenant?.code || '' };
      if (!S.who || S.who.userId !== who.userId || S.who.clinic !== who.clinic) {
        S.who = who;
        try { await tx('keys', 'readwrite', (s) => s.put(who, 'who')); } catch { /* bỏ qua */ }
        await reload();
        for (const it of S.items.filter((x) => !core.isMine(x, who.userId, who.clinic))) await removeItem(it);   // máy dùng chung: việc của người trước bị xóa
      }
      S.needLogin = false;
      await markSeen();
    } else if (r.status === 401) { S.needLogin = true; if (await purgeIfLapsed()) return S.who; }
  } catch { S.netFail = true; /* giữ danh tính đã nhớ */ }
  return S.who;
}

// Lần cuối máy chủ xác nhận phiên còn hợp lệ (ms). Ghi tối đa 5 phút một lần.
async function markSeen() {
  const now = Date.now();
  if (S.seen && now - S.seen < 300e3) return;
  S.seen = now;
  try { await tx('keys', 'readwrite', (s) => s.put(now, 'seen')); } catch { /* bỏ qua */ }
}
// Phiên đã hết (401) và lần cuối thấy hợp lệ quá 8 giờ: xóa hàng chờ. Trả true nếu đã xóa.
async function purgeIfLapsed() {
  if (S.seen == null) { try { S.seen = (await tx('keys', 'readonly', (s) => s.get('seen'))) ?? null; } catch { /* không có IndexedDB */ } }
  if (!core.sessionLapsed(S.seen, Date.now(), true)) return false;
  await clearAll();
  S.seen = null;
  try { await tx('keys', 'readwrite', (s) => s.delete('seen')); } catch { /* bỏ qua */ }
  return true;
}

export async function bindQueue() {
  const w = await ensureWho();
  startTimers();
  await reload();
  emit();
  if (w) run(false);
  return w;
}

export async function enqueue({ orderId, orderCode, file, name, kind, clientKey }) {
  const w = await ensureWho();
  if (!w) throw new Error('Chưa xác định được tài khoản, cần có mạng để tải lên');
  await reload();
  const room = core.roomFor(S.items, w.userId, w.clinic, file.size);
  if (!room.ok) throw new Error(room.reason);
  const now = Date.now();
  const dup = S.items.find((x) => x.clientKey === clientKey && core.isMine(x, w.userId, w.clinic));
  if (dup) return { id: dup.id };
  let blob;
  try { blob = await seal(await file.arrayBuffer()); } catch { throw new Error('Không lưu được tệp trên máy (trình duyệt không cho phép lưu). Cần có mạng để tải lên'); }
  const item = { userId: w.userId, clinic: w.clinic, orderId, orderCode: String(orderCode || '').slice(0, 40), name: String(name).slice(0, 200), size: file.size, kind, clientKey, createdAt: now, attempts: 0, nextAt: now + 5e3, status: 'pending', blob };
  try { item.id = await idbAdd(item); } catch { item.id = --S.memId; item.mem = file; }   // IndexedDB lỗi: chỉ giữ trong bộ nhớ của trang
  S.items = [...S.items, item];
  emit();
  return { id: item.id };
}

export async function discard(id) {
  const it = S.items.find((x) => x.id === id && S.who && core.isMine(x, S.who.userId, S.who.clinic));
  if (it) await removeItem(it);
  emit();
}

// Gửi lại các việc đến hạn. force: bỏ qua giãn cách.
async function run(force) {
  if (S.running || !S.who || (typeof navigator !== 'undefined' && navigator.onLine === false)) { emit(); return; }
  S.running = true; emit();
  const body = async () => {
    await reload();
    const now = Date.now(), me = S.who;
    for (const it of core.expiredAll(S.items, now)) await patchItem(it, core.expirePatch(it));
    const list = core.due(S.items, { ...me, now, force });
    if (!list.length) return;
    let who;
    try { who = await raw('/api/me', 'GET'); } catch { S.netFail = true; return; }
    if (who.status >= 500) { S.netFail = true; return; }
    if (!who.ok || who.data?.user?.id !== me.userId) { S.needLogin = true; if (who.status === 401) await purgeIfLapsed(); return; }
    S.needLogin = false;
    await markSeen();
    let sent = 0;
    for (const it of list) {
      let plain;
      try { plain = it.mem ? await it.mem.arrayBuffer() : await unseal(it.blob); } catch { await patchItem(it, { status: 'failed', error: 'Không đọc được tệp đã lưu trên máy, hãy chọn lại tệp', blob: null }); continue; }
      S.active.add(it.id); emit();
      let r, msg = '';
      try { await uploadFile(it, { blob: new Blob([plain]) }); r = { status: 200 }; } catch (e) { r = e.status ? { status: e.status } : { network: true }; msg = e.message || ''; }
      S.active.delete(it.id);
      S.netFail = !!r.network;
      const oc = core.classify(r), a = core.applyOutcome(it, oc, Date.now(), { error: msg, jitter: Math.random() });
      if (a.stop) { S.needLogin = true; break; }
      if (a.remove) { await removeItem(it); sent++; S.doneFns.forEach((f) => { try { f(it); } catch { /* người nghe lỗi */ } }); } else await patchItem(it, a.patch);
      emit();
      if (r.network) break;
    }
    if (sent) toast(`Đã gửi ${sent} tệp chờ mạng`);
  };
  try {
    if (navigator.locks) await navigator.locks.request('bonedoc-imgq-flush', { ifAvailable: true }, (lock) => (lock ? body() : null));
    else await body();
  } catch { /* lần sau thử lại */ } finally { S.running = false; emit(); }
}
export const flush = () => run(true);
export const onUploaded = (fn) => { S.doneFns.add(fn); return () => S.doneFns.delete(fn); };

// Số tệp đang chờ trên máy (để hộp hỏi khi đăng xuất nói rõ sẽ mất bao nhiêu tệp).
export async function countAll() { await reload(); return S.items.length; }

// Đăng xuất: xóa mọi tệp chờ (và danh tính nhớ) khỏi máy.
export async function clearAll() {
  await reload();
  for (const it of [...S.items]) await removeItem(it);
  S.who = null;
  S.seen = null;
  try { await tx('keys', 'readwrite', (s) => { s.delete('who'); return s.delete('seen'); }); } catch { /* bỏ qua */ }
  emit();
}

function startTimers() {
  if (S.timers || typeof window === 'undefined') return;
  S.timers = true;
  window.addEventListener('online', () => { S.netFail = false; emit(); run(true); });
  window.addEventListener('offline', () => emit());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') run(false); });
  const t = setInterval(() => { if (document.visibilityState === 'visible') run(false); }, 15e3); t.unref?.();
}

const snapshot = () => (S.snap ||= {
  all: S.who ? S.items.filter((x) => core.isMine(x, S.who.userId, S.who.clinic)).map((x) => ({
    id: x.id, orderId: x.orderId, name: x.name, size: x.size, kind: x.kind, error: x.error || '',
    status: x.status === 'failed' ? 'failed' : S.active.has(x.id) ? 'uploading' : 'pending',
  })) : [],
  offline: (typeof navigator !== 'undefined' && navigator.onLine === false) || S.netFail, needLogin: S.needLogin, flush, discard,
});
const subscribe = (f) => { listeners.add(f); return () => listeners.delete(f); };
export function useUpq(orderId) {
  const s = useSyncExternalStore(subscribe, snapshot, snapshot);
  return { items: s.all.filter((x) => x.orderId === orderId), offline: s.offline, needLogin: s.needLogin, flush: s.flush, discard: s.discard };
}
