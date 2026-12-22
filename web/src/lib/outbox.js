// Hộp thư đi khi mất mạng: gửi yêu cầu ghi, mất mạng thì xếp hàng trên máy và tự gửi lại khi có mạng.
// Hợp đồng (docs/WAVE4_BRIEF.md 4.6):
//   bind({ userId, clinic })  khung app (staff/Shell.jsx) gọi sau đăng nhập. Việc chờ gắn với đúng người + phòng khám:
//       CHỈ gửi lại khi đúng người đó đăng nhập lại (máy dùng chung). Trước mỗi lượt gửi hỏi /api/me để chắc phiên là của người đó.
//   send({ method, url, body, label, key }) -> Promise<{ queued: false, data } | { queued: true, id }>
//       key: khóa chống trùng (cùng key đang chờ thì thay bằng bản mới). CHỈ dùng cho thao tác gửi lại an toàn
//       (ghi đè cùng giá trị, hoặc máy chủ từ chối bản trùng bằng 409). Lỗi 4xx của máy chủ: không xếp hàng, ném lỗi như api().
//       label: chữ hiện cho người dùng ("Sinh hiệu - phiếu A012"), KHÔNG chứa chẩn đoán/kết quả.
//   useOutbox() -> { pending, failed: [{ id, label, error }], flush(), discard(id), offline, needLogin }   (của người đang bind)
//   flush() -> Promise<void>
//   clearMine() -> Promise<void>   xóa mọi việc của người đang bind (gọi khi đăng xuất, sau khi người dùng đồng ý)
//   Hạn theo việc: nháp dp (key 'dp:') 8 giờ, việc khác 24 giờ. 409 của việc 'dp:' = xung đột (failed + lời báo), việc khác = trùng.
//   take_over không bao giờ nằm trong thân xếp hàng.
// Lưu: IndexedDB 'bonedoc-outbox'. Thân yêu cầu mã hóa AES-GCM bằng khóa WebCrypto KHÔNG TRÍCH XUẤT được (lưu trong chính IndexedDB:
// mã nguồn trang không đọc được byte của khóa). Không dùng localStorage/Cache Storage. Logic thuần: outbox-core.js.
import { useSyncExternalStore } from 'react';
import { api, raw, ApiError } from './api.js';
import { toast } from '../ui/toast.js';
import * as core from './outbox-core.js';

const DB_NAME = 'bonedoc-outbox';
const S = { userId: null, clinic: '', items: [], netFail: false, needLogin: false, running: false, snap: null, timers: false, memId: 0 };
const listeners = new Set();
const emit = () => { S.snap = null; listeners.forEach((f) => { try { f(); } catch { /* người nghe lỗi */ } }); };

// ---------- IndexedDB (tốt nhất có thể: lỗi/không có thì hộp thư chỉ nằm trong bộ nhớ của trang) ----------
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

// ---------- Mã hóa thân yêu cầu ----------
async function cryptoKey() {
  const get = () => tx('keys', 'readonly', (s) => s.get('main'));
  const k = await get();
  if (k) return k;
  const nk = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);   // extractable = false
  try { await tx('keys', 'readwrite', (s) => s.add(nk, 'main')); } catch { /* tab khác tạo trước */ }
  return (await get()) || nk;
}
async function seal(body) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cryptoKey(), new TextEncoder().encode(JSON.stringify(body ?? null)));
  return { iv, data };
}
async function unseal(b) {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.iv }, await cryptoKey(), b.data);
  return JSON.parse(new TextDecoder().decode(plain));
}

// ---------- Trạng thái ----------
async function reload() {
  try {
    const rows = await idbAll();
    const mem = S.items.filter((x) => x.id < 0);   // việc chỉ nằm trong bộ nhớ (IndexedDB lỗi)
    S.items = [...rows, ...mem];
  } catch { /* giữ bộ nhớ */ }
}
async function patchItem(it, patch) {
  Object.assign(it, patch);
  if (it.id > 0) { try { await idbPut(it); } catch { /* bộ nhớ vẫn đúng */ } }
}
async function removeItem(it) {
  S.items = S.items.filter((x) => x.id !== it.id);
  if (it.id > 0) { try { await idbDel(it.id); } catch { /* bỏ qua */ } }
}

export function bind({ userId, clinic } = {}) {
  if (userId == null) return;
  const c = clinic || '';
  if (S.userId === userId && S.clinic === c) return;
  S.userId = userId; S.clinic = c; S.needLogin = false;
  startTimers();
  emit();
  reload().then(() => { emit(); run(true); });
}

export async function send({ method = 'POST', url, body, label, key } = {}) {
  if (S.userId == null) return { queued: false, data: await api(url, method, body) };   // chưa bind: như api()
  if (navigator.onLine !== false) {
    try {
      const data = await api(url, method, body, { quiet: true });
      if (S.netFail) { S.netFail = false; emit(); run(false); }
      return { queued: false, data };
    } catch (e) {
      if (e instanceof ApiError) {
        if (!core.shouldQueue({ status: e.status })) { if (e.status !== 401) toast(e.message, true); throw e; }
      } else if (e?.name === 'AbortError') throw e;
      S.netFail = true;   // lỗi kết nối hoặc 502-504: xếp hàng
    }
  }
  if (!core.replaySafe(String(method).toUpperCase(), key)) {   // không an toàn để gửi lại: báo cần mạng, không lưu
    const e = new ApiError('Mất mạng: việc này cần có mạng, chưa được lưu', 0, null);
    toast(e.message, true);
    throw e;
  }
  await reload();
  if (!core.hasRoom(S.items, S.userId, S.clinic)) throw new Error('Hộp thư đi đầy, hãy gửi hoặc bỏ bớt việc chờ');
  const now = Date.now();
  const item = { userId: S.userId, clinic: S.clinic, method, url, label: String(label || 'Việc chờ gửi').slice(0, 80), key: key || null, createdAt: now, attempts: 0, nextAt: now + core.BASE_DELAY_MS, status: 'pending', body: await seal(core.queueBody(body)) };
  const next = core.enqueue(S.items, item);
  const replaced = S.items.filter((x) => !next.includes(x));
  try { item.id = await idbAdd(item); } catch { item.id = --S.memId; }
  for (const r of replaced) if (r.id > 0) await idbDel(r.id).catch(() => {});
  S.items = next;
  emit();
  return { queued: true, id: item.id };
}

export async function discard(id) {
  const it = S.items.find((x) => x.id === id && core.isMine(x, S.userId, S.clinic));
  if (it) await removeItem(it);
  emit();
}

// Gửi lại các việc đến hạn. force: bỏ qua giãn cách (người dùng bấm, hoặc vừa có mạng/mở lại app).
async function run(force) {
  if (S.running || S.userId == null || navigator.onLine === false) { emit(); return; }
  S.running = true; emit();
  const body = async () => {
    await reload();
    const now = Date.now(), me = { userId: S.userId, clinic: S.clinic };
    // quá hạn của MỌI người trên máy: bỏ thân yêu cầu (máy dùng chung, người kia có thể không quay lại)
    for (const it of core.expiredAll(S.items, now)) await patchItem(it, core.expirePatch(it));
    const list = core.due(S.items, { ...me, now, force });
    if (!list.length) return;
    // Chắc chắn phiên hiện tại là của người đã xếp hàng việc này (máy dùng chung)
    let who;
    try { who = await raw('/api/me', 'GET', undefined, { headers: S.clinic ? { 'X-Clinic': S.clinic } : {} }); } catch { S.netFail = true; return; }
    if (who.status >= 500) { S.netFail = true; return; }
    if (!who.ok || who.data?.user?.id !== S.userId) { S.needLogin = true; return; }
    S.needLogin = false;
    let sent = 0;
    for (const it of list) {
      let r, msg = '', payload;
      // Giải mã riêng: dữ liệu hỏng/mất khóa thì việc đó vào "không gửi được", KHÔNG coi là mất mạng (không chặn các việc sau)
      try { payload = await unseal(it.body); } catch { await patchItem(it, { status: 'failed', error: 'Không đọc được dữ liệu đã lưu trên máy, hãy nhập lại', body: null }); continue; }
      try {
        const res = await raw(it.url, it.method, payload, { headers: it.clinic ? { 'X-Clinic': it.clinic } : {} });
        r = { status: res.status }; msg = res.data?.error || '';
      } catch (e) { r = { network: true }; }
      S.netFail = !!r.network;
      const oc = core.classify(r, it);
      const a = core.applyOutcome(it, oc, Date.now(), { error: msg, jitter: Math.random() });
      if (a.stop) { S.needLogin = true; break; }
      if (a.remove) { await removeItem(it); if (oc === 'ok') sent++; } else await patchItem(it, a.patch);
      if (oc === 'conflict') toast('Nháp báo cáo chưa lưu: ca đã có người khác sửa hoặc đã ký. Mở ca để xem.', true);
      if (r.network) break;   // mất mạng giữa chừng: dừng lượt
    }
    if (sent) toast(`Đã gửi ${sent} việc chờ`);
  };
  try {
    if (navigator.locks) await navigator.locks.request('bonedoc-outbox-flush', { ifAvailable: true }, (lock) => (lock ? body() : null));   // một tab gửi một lúc
    else await body();
  } catch { /* lần sau thử lại */ } finally { S.running = false; emit(); }
}
export const flush = () => run(true);

// Đăng xuất: xóa mọi việc (chờ + không gửi được) của người đang bind khỏi máy. Gọi sau khi người dùng đồng ý.
export async function clearMine() {
  if (S.userId == null) return;
  await reload();
  for (const it of core.ofUser(S.items, S.userId)) await removeItem(it);
  emit();
}

function startTimers() {
  if (S.timers || typeof window === 'undefined') return;
  S.timers = true;
  window.addEventListener('online', () => { S.netFail = false; emit(); run(true); });
  window.addEventListener('offline', () => emit());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') run(true); });
  const t = setInterval(() => { if (document.visibilityState === 'visible') run(false); }, 30e3); t.unref?.();
}

const snapshot = () => (S.snap ||= {
  ...core.summary(S.items, S.userId, S.clinic),
  offline: (typeof navigator !== 'undefined' && navigator.onLine === false) || S.netFail, needLogin: S.needLogin, running: S.running,
  flush, discard,
});
const subscribe = (f) => { listeners.add(f); return () => listeners.delete(f); };
export const useOutbox = () => useSyncExternalStore(subscribe, snapshot, snapshot);

// Chỉ để kịch bản kiểm thử giao diện (scripts/ui-flows/mwp.js) gọi send() không qua màn hình: bật bằng localStorage 'wp.debug' = '1'.
// Cùng quyền với mã của trang (cùng phiên, cùng API), không mở thêm gì.
if (typeof window !== 'undefined') { try { if (localStorage.getItem('wp.debug') === '1') window.__outbox = { send, flush, bind }; } catch { /* chế độ riêng tư */ } }
