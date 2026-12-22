// Tải dữ liệu 2 nguồn cho app Đọc phim. Đối tác: hợp đồng WAVE5_BRIEF 6.1 (DPS); nội bộ: /api/clinical/imaging/* (wave2.js).
// Mỗi nguồn trả { state: 'ok' | 'updating' | 'forbidden' | 'error', items, error }. 'updating' = máy chủ chưa có route (404/501): màn hình báo êm.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../lib.js';
import { fromPtl, internalOpen, sentIds, mergeItems, isMineSigned, shortHash, sortRecent, modalityLabel } from './lib.js';

const quiet = { quiet: true };
const get = (url) => api(url, 'GET', undefined, quiet);
const fail = (e) => (e instanceof ApiError && (e.status === 404 || e.status === 501) ? { state: 'updating', items: [] }
  : e instanceof ApiError && e.status === 403 ? { state: 'forbidden', items: [] } : { state: 'error', items: [], error: e });

export const isPartner = (me) => me?.user?.kind === 'partner';

export async function loadWork(me) {
  const now = Date.now();
  if (isPartner(me)) {
    try { const rows = await get('/api/imaging/ptl/worklist'); return { ptl: { state: 'ok', items: (Array.isArray(rows) ? rows : []).map((o) => fromPtl(o, now)) }, in: null }; } catch (e) { return { ptl: fail(e), in: null }; }
  }
  try {
    const [reports, orders] = await Promise.all([get('/api/clinical/imaging/reports'), get('/api/imaging/orders').catch(() => [])]);
    return { ptl: null, in: { state: 'ok', items: internalOpen(reports, sentIds(orders), now) } };
  } catch (e) { return { ptl: null, in: fail(e) }; }
}

// Danh sách đã ký của tôi (gần nhất trước), kèm mã băm/chữ ký rút gọn (đọc chi tiết tối đa `limit` ca).
export async function loadDone(me, limit = 12) {
  const name = me.user.full_name;
  if (isPartner(me)) {
    try {
      const rows = (await get('/api/imaging/ptl/orders')).filter((o) => isMineSigned(o, name)).slice(0, limit);
      const out = await Promise.all(rows.map(async (o) => {
        const d = await get(`/api/imaging/ptl/orders/${o.id}`).catch(() => null);
        const r = d?.report || {};
        return { src: 'ptl', id: o.id, key: `ptl:${o.id}`, name: o.patient?.full_name || '', year: String(o.patient?.dob || '').slice(0, 4), title: [modalityLabel(o.modality), o.body_part].filter(Boolean).join(' · '),
          signedAt: r.read_at || o.submitted_at || '', hash: shortHash(r.sign_hash || r.signature), critical: !!(r.critical ?? o.critical), code: o.code };
      }));
      return { state: 'ok', items: sortRecent(out) };
    } catch (e) { return fail(e); }
  }
  try {
    const rows = (await get('/api/clinical/imaging/reports?status=approved')).slice(0, limit * 2);
    const out = (await Promise.all(rows.map(async (r) => {
      const d = await get(`/api/clinical/imaging/${r.id}/report`).catch(() => null);
      if (!d?.report || d.report.approved_by !== name) return null;
      return { src: 'in', id: r.id, key: `in:${r.id}`, name: r.full_name, year: r.birth_year ? String(r.birth_year) : '', title: r.service_name, signedAt: d.report.approved_at || '', hash: shortHash(d.report.signature), critical: /^\[NGUY KỊCH\]/.test(d.report.conclusion || ''), code: r.patient_code };
    }))).filter(Boolean).slice(0, limit);
    return { state: 'ok', items: sortRecent(out) };
  } catch (e) { return fail(e); }
}

// Gọi loader khi mở, rồi lặp lại mỗi `ms` khi tab trình duyệt đang hiện. Trả { data, loading, reload }.
export function usePolled(loader, deps, ms = 30000) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const live = useRef(true);
  const fn = useRef(loader);
  fn.current = loader;
  const run = useCallback(async () => {
    const r = await fn.current();
    if (live.current) { setData(r); setLoading(false); }
  }, []);
  useEffect(() => { live.current = true; setLoading(true); run(); return () => { live.current = false; }; }, deps);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') run(); }, ms);
    return () => clearInterval(t);
  }, [run, ms]);
  return { data, loading, reload: run };
}

export const merged = (d) => (d ? mergeItems(d.ptl?.items || [], d.in?.items || []) : []);
