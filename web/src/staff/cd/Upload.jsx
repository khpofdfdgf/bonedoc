// Tải ảnh/PDF của một ca chụp từ điện thoại: chọn nhiều tệp (DICOM, JPG, PNG, PDF) hoặc chụp ảnh bằng camera; tải theo phần 1 MB
// (POST /files -> PUT /files/:id/parts/:n base64 -> POST /files/:id/complete), tự thử lại phần lỗi 3 lần, nút "Thử lại" cho tệp lỗi.
// Không xếp hàng khi mất mạng (tệp lớn): báo "Cần có mạng". Viết riêng cho điện thoại vì Uploader của bản máy tính (web/src/pages/imaging) không có camera
// và dùng nút/bảng của bản máy tính; cùng API.
import { useRef, useState } from 'react';
import { raw } from '../../lib/api.js';
import { Btn, Icon } from '../ui.js';
import { uploadKind, sizeText, kindLabel } from './lib.js';
import './cd.css';

const PART = 1048576, PART_PAR = 3, FILE_PAR = 2;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fatal = (st) => st >= 400 && st < 500 && st !== 429 && st !== 408;
const b64 = (blob) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] || ''); fr.onerror = () => rej(new Error('Không đọc được tệp')); fr.readAsDataURL(blob); });
const makeSem = (n) => {
  let active = 0; const waiting = [];
  const next = () => { while (active < n && waiting.length) { active++; waiting.shift()(); } };
  return (fn) => new Promise((res, rej) => { waiting.push(() => fn().then(res, rej).finally(() => { active--; next(); })); next(); });
};
const fail = (r, d) => { const e = new Error(r?.data?.error || d || `Lỗi ${r?.status}`); e.status = r?.status; return e; };

export default function Upload({ orderId, onChange, disabled }) {
  const [, tick] = useState(0);
  const items = useRef([]);
  const sems = useRef({ part: makeSem(PART_PAR), file: makeSem(FILE_PAR) });
  const fileIn = useRef(null), camIn = useRef(null);
  const render = () => tick((n) => n + 1);
  const base = '/api/imaging/ptl';

  async function putPart(it, n) {
    const data = await b64(it.file.slice(n * PART, Math.min(it.size, (n + 1) * PART)));
    let last;
    for (let a = 0; a < 3; a++) {
      try {
        const r = await raw(`${base}/files/${it.fileId}/parts/${n}`, 'PUT', { data });
        if (r.ok) return;
        last = fail(r);
        if (fatal(r.status)) throw last;
      } catch (e) { last = e; if (e.status && fatal(e.status)) throw e; }
      await sleep(500 * 2 ** a);
    }
    throw last;
  }

  async function run(it) {
    it.status = 'uploading'; it.error = null; render();
    try {
      if (!it.fileId) {
        const i = await raw(`${base}/orders/${orderId}/files`, 'POST', { name: it.name, size: it.size, kind: it.kind });
        if (!i.ok) throw fail(i);
        Object.assign(it, { fileId: i.data.id, parts: i.data.parts, partsDone: new Set(), done: 0 });
      }
      const todo = Array.from({ length: it.parts }, (_, n) => n).filter((n) => !it.partsDone.has(n));
      await Promise.all(todo.map((n) => sems.current.part(async () => {
        await putPart(it, n);
        it.partsDone.add(n); it.done = Math.min(it.size, it.partsDone.size * PART); render();
      })));
      const c = await raw(`${base}/files/${it.fileId}/complete`, 'POST', {});
      if (!c.ok) {
        if (c.status === 409 && c.data?.missing) c.data.missing.forEach((n) => it.partsDone.delete(n));
        else it.fileId = null;   // bị từ chối (sai định dạng...): lần thử lại tạo tệp mới
        throw fail(c);
      }
      it.status = 'done'; it.done = it.size; it.warning = c.data.warning || null;
    } catch (e) {
      if (e.status === 404 || e.status === 409) it.fileId = null;
      it.status = 'error';
      it.error = !navigator.onLine || e.name === 'TypeError' ? 'Cần có mạng để tải lên. Kiểm tra mạng rồi bấm Thử lại.' : (e.message || 'Lỗi tải lên');
    }
    render();
    onChange?.();
  }
  const start = (it) => sems.current.file(() => run(it));

  async function add(list) {
    const fresh = [];
    for (const f of Array.from(list)) {
      const kind = uploadKind(f.name, f.type);
      const it = { key: `${Date.now()}-${items.current.length}-${Math.random()}`, file: f, name: f.name || 'anh.jpg', size: f.size, kind, status: 'queued', done: 0, error: null };
      if (!f.size) Object.assign(it, { status: 'skipped', error: 'Tệp rỗng' });
      else if (!kind) Object.assign(it, { status: 'skipped', error: 'Chỉ nhận DICOM, JPG, PNG hoặc PDF' });
      else if (kind === 'dicom' && (await f.slice(128, 132).text()) !== 'DICM') Object.assign(it, { status: 'skipped', error: 'Không phải tệp DICOM (thiếu chữ ký DICM)' });
      items.current.push(it); fresh.push(it);
    }
    render();
    fresh.filter((i) => i.status === 'queued').forEach(start);
  }
  const pick = (e) => { add(e.target.files); e.target.value = ''; };

  const all = items.current, ok = all.filter((i) => i.status === 'done'), bad = all.filter((i) => i.status === 'error'), skipped = all.filter((i) => i.status === 'skipped');
  const live = all.filter((i) => i.status !== 'skipped'), total = live.reduce((a, i) => a + i.size, 0), done = live.reduce((a, i) => a + i.done, 0);
  const busy = live.some((i) => i.status === 'uploading' || i.status === 'queued');

  return (
    <div className="pa-stack" data-cd="upload">
      <div className="pa-grid2">
        <Btn icon="upload" disabled={disabled} onClick={() => fileIn.current?.click()} data-cd="pick">Chọn tệp</Btn>
        <Btn icon="camera" kind="secondary" disabled={disabled} onClick={() => camIn.current?.click()} data-cd="shoot">Chụp ảnh</Btn>
      </div>
      <input ref={fileIn} className="cd-hidden" type="file" multiple data-cd="file-input" aria-label="Chọn tệp DICOM, JPG, PNG, PDF" tabIndex={-1} onChange={pick} />
      <input ref={camIn} className="cd-hidden" type="file" accept="image/*" capture="environment" data-cd="photo-input" aria-label="Chụp ảnh bằng camera" tabIndex={-1} onChange={pick} />
      <p className="pa-muted cd-small">DICOM, JPG, PNG (ảnh) hoặc PDF (kết quả từ hệ thống của trung tâm). Mỗi tệp tối đa 100 MB. Ảnh được mã hóa khi lưu.</p>
      {all.length > 0 && (
        <>
          <p role="status" aria-live="polite" data-cd="up-summary" className="cd-sum">
            {busy ? 'Đang tải' : 'Đã xử lý'}: <b>{ok.length}</b>/{live.length} tệp ({sizeText(done)} / {sizeText(total)})
            {bad.length > 0 && <span className="cd-bad"> · {bad.length} lỗi</span>}
            {skipped.length > 0 && <span className="pa-muted"> · {skipped.length} tệp bỏ qua</span>}
          </p>
          <div className={'cd-bar' + (bad.length ? ' bad' : '')} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={total ? Math.round((done / total) * 100) : 0}>
            <i style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
          </div>
          <div className="cd-ups">
            {all.filter((i) => i.status !== 'done' || i.warning).slice(-50).map((i) => (
              <div className="cd-up" key={i.key}>
                <div className="cd-up-top">
                  <span className="cd-up-name">{i.name}</span>
                  {i.kind ? <span className="pa-muted cd-small">{kindLabel(i.kind)} · {sizeText(i.size)}</span> : null}
                  {i.status === 'uploading' && <span className="pa-muted">{Math.round((i.done / i.size) * 100)}%</span>}
                  {i.status === 'queued' && <span className="pa-muted">Chờ</span>}
                  {i.status === 'done' && <Icon name="check" size={16} />}
                  {i.status === 'error' && <Btn kind="ghost" icon="refresh" onClick={() => start(i)} data-cd="retry">Thử lại</Btn>}
                </div>
                {i.error ? <div className={i.status === 'error' ? 'cd-bad' : 'pa-muted'}>{i.error}</div> : null}
                {i.warning ? <div className="cd-warn" role="alert">{i.warning}</div> : null}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
