// Tải ảnh/PDF của một ca chụp từ điện thoại: chọn nhiều tệp (DICOM, JPG, PNG, PDF) hoặc chụp ảnh bằng camera; tải theo phần 1 MB
// (POST /files -> PUT /files/:id/parts/:n base64 -> POST /files/:id/complete) qua uploadFile() của upq.js, tự thử lại phần lỗi 3 lần.
// Mất mạng: tệp ≤ 25 MB được giữ trên máy (hàng chờ riêng, mã hóa, upq.js), tự gửi lại khi có mạng, máy chủ chống trùng bằng client_key.
// Tệp lớn hơn giới hạn: báo "Cần có mạng". Viết riêng cho điện thoại vì Uploader của bản máy tính (web/src/pages/imaging) không có camera
// và dùng nút/bảng của bản máy tính; cùng API.
import { useEffect, useRef, useState } from 'react';
import { Btn, Icon } from '../ui.js';
import { uploadKind, sizeText, kindLabel, isHeic, HEIC_MSG } from './lib.js';
import { uploadFile, enqueue, bindQueue, useUpq, onUploaded, isNetworkError } from './upq.js';
import { makeKey, LIMIT_TEXT } from './upq-core.js';
import './cd.css';

const PART_PAR = 3, FILE_PAR = 2;
const makeSem = (n) => {
  let active = 0; const waiting = [];
  const next = () => { while (active < n && waiting.length) { active++; waiting.shift()(); } };
  return (fn) => new Promise((res, rej) => { waiting.push(() => fn().then(res, rej).finally(() => { active--; next(); })); next(); });
};

export default function Upload({ orderId, orderCode, onChange, disabled }) {
  const [, tick] = useState(0);
  const items = useRef([]);
  const sems = useRef({ part: makeSem(PART_PAR), file: makeSem(FILE_PAR) });
  const fileIn = useRef(null), camIn = useRef(null);
  const render = () => tick((n) => n + 1);
  const q = useUpq(orderId);
  useEffect(() => { bindQueue().catch(() => {}); return onUploaded((it) => { if (it.orderId === orderId) onChange?.(); }); }, [orderId]);   // eslint-disable-line react-hooks/exhaustive-deps

  async function run(it) {
    it.status = 'uploading'; it.error = null; render();
    try {
      const r = await uploadFile({ orderId, name: it.name, size: it.size, kind: it.kind, clientKey: it.clientKey }, { blob: it.file, sem: sems.current.part, onPart: (n) => { it.done = n; render(); } });
      it.status = 'done'; it.done = it.size; it.warning = r.warning || null;
    } catch (e) {
      if (isNetworkError(e)) {
        try { await enqueue({ orderId, orderCode, file: it.file, name: it.name, kind: it.kind, clientKey: it.clientKey }); it.status = 'saved'; it.error = null; }
        catch (qe) { it.status = 'error'; it.error = qe.message; }
      } else { it.status = 'error'; it.error = e.message || 'Lỗi tải lên'; if (e.status && e.status < 500) it.clientKey = makeKey(crypto.getRandomValues(new Uint8Array(16))); }   // máy chủ đã từ chối tệp này: lần thử lại dùng mã mới
    }
    render();
    onChange?.();
  }
  const start = (it) => sems.current.file(() => run(it));
  async function add(list) {
    const fresh = [];
    for (const f of Array.from(list)) {
      const kind = uploadKind(f.name, f.type);
      const it = { clientKey: makeKey(crypto.getRandomValues(new Uint8Array(16))), key: `${Date.now()}-${items.current.length}-${Math.random()}`, file: f, name: f.name || 'anh.jpg', size: f.size, kind, status: 'queued', done: 0, error: null };
      if (!f.size) Object.assign(it, { status: 'skipped', error: 'Tệp rỗng' });
      else if (isHeic(f.name, f.type)) Object.assign(it, { status: 'skipped', error: HEIC_MSG });
      else if (!kind) Object.assign(it, { status: 'skipped', error: 'Chỉ nhận DICOM, JPG, PNG hoặc PDF' });
      else if (kind === 'dicom' && (await f.slice(128, 132).text()) !== 'DICM') Object.assign(it, { status: 'skipped', error: 'Không phải tệp DICOM (thiếu chữ ký DICM)' });
      items.current.push(it); fresh.push(it);
    }
    render();
    fresh.filter((i) => i.status === 'queued').forEach(start);
  }
  const pick = (e) => { add(e.target.files); e.target.value = ''; };

  const all = items.current.filter((i) => i.status !== 'saved'), ok = all.filter((i) => i.status === 'done'), bad = all.filter((i) => i.status === 'error'), skipped = all.filter((i) => i.status === 'skipped');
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
      <p className="pa-muted cd-small">DICOM, JPG, PNG (ảnh) hoặc PDF (kết quả từ hệ thống của trung tâm). Mỗi tệp tối đa 100 MB. Ảnh được mã hóa khi lưu. {LIMIT_TEXT}.</p>
      {q.items.length > 0 && (
        <div className="cd-ups" data-cd="upq" role="status" aria-live="polite">
          <p className="cd-sum">{q.items.filter((i) => i.status !== 'failed').length > 0 ? `Đang chờ mạng: ${q.items.filter((i) => i.status !== 'failed').length} tệp. App tự gửi lại khi có mạng.` : 'Có tệp không gửi được.'}{q.offline ? ' (Đang mất mạng)' : ''}{q.needLogin ? ' Cần đăng nhập lại để gửi.' : ''}</p>
          {q.items.map((i) => (
            <div className="cd-up" key={i.id} data-cd="upq-item" data-status={i.status}>
              <div className="cd-up-top">
                <span className="cd-up-name">{i.name}</span>
                <span className="pa-muted cd-small">{kindLabel(i.kind)} · {sizeText(i.size)}</span>
                <span className={i.status === 'failed' ? 'cd-bad' : 'pa-muted'}>{i.status === 'uploading' ? 'Đang gửi' : i.status === 'failed' ? 'Không gửi được' : 'Chờ mạng'}</span>
                <Btn kind="ghost" onClick={() => q.discard(i.id)} data-cd="upq-drop">Bỏ</Btn>
              </div>
              {i.error ? <div className="cd-bad">{i.error}</div> : null}
            </div>
          ))}
          {!q.offline && q.items.some((i) => i.status === 'pending') ? <Btn kind="ghost" icon="refresh" onClick={() => q.flush()} data-cd="upq-flush">Gửi ngay</Btn> : null}
        </div>
      )}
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
