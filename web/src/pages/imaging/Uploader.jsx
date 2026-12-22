// Tải ảnh DICOM / JPG / PNG / PDF kết quả lên một ca chụp: chọn nhiều tệp hoặc cả thư mục, tải song song theo phần 1 MB,
// thanh tiến độ, tự thử lại phần lỗi (3 lần), nút "Thử lại" cho tệp lỗi. Dùng ở cổng đối tác (điện thoại 390 px và máy tính).
import { useRef, useState } from 'react';
import { raw } from '../../lib/api.js';
import { Button, Icon } from '../../ui/index.js';
import { fmtSize } from './common.js';
import s from './imaging.module.css';

const PART = 1048576, PART_PAR = 4, FILE_PAR = 5;
const JUNK = /(^|\/)(dicomdir|\.ds_store|thumbs\.db)$|\.(txt|xml|html?|exe|dll|ini|log|json|csv|zip|jar|js|css|db)$/i;
// Ảnh HEIC (iPhone) chưa nhận: báo ngay trên máy, cùng lời với app /m (staff/cd/lib.js). Máy chủ cũng chặn.
const HEIC = /\.(heic|heif)$/i;
const HEIC_MSG = 'Ảnh HEIC chưa nhận. Trên iPhone: Cài đặt > Camera > Định dạng > Tương thích nhất, hoặc chọn ảnh JPEG';

const makeSem = (n) => {
  let active = 0; const waiting = [];
  const next = () => { while (active < n && waiting.length) { active++; waiting.shift()(); } };
  return (fn) => new Promise((res, rej) => { waiting.push(() => fn().then(res, rej).finally(() => { active--; next(); })); next(); });
};
const b64 = (blob) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] || ''); fr.onerror = () => rej(new Error('Không đọc được tệp')); fr.readAsDataURL(blob); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kindOf = (name) => (/\.pdf$/i.test(name) ? 'report_pdf' : /\.(jpe?g|png)$/i.test(name) ? 'image' : 'dicom');
const fatal = (st) => st >= 400 && st < 500 && st !== 429 && st !== 408;

export default function Uploader({ orderId, onChange, disabled }) {
  const [, tick] = useState(0);
  const items = useRef([]);
  const sems = useRef({ part: makeSem(PART_PAR), file: makeSem(FILE_PAR) });
  const [over, setOver] = useState(false);
  const render = () => tick((n) => n + 1);
  const base = `/api/imaging/ptl`;

  async function putPart(it, n) {
    const data = await b64(it.file.slice(n * PART, Math.min(it.size, (n + 1) * PART)));
    let last;
    for (let a = 0; a < 3; a++) {
      try {
        const r = await raw(`${base}/files/${it.fileId}/parts/${n}`, 'PUT', { data });
        if (r.ok) return;
        last = new Error(r.data?.error || `Lỗi ${r.status}`); last.status = r.status;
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
        if (!i.ok) throw new Error(i.data?.error || `Lỗi ${i.status}`);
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
        throw new Error(c.data?.error || `Lỗi ${c.status}`);
      }
      it.status = 'done'; it.done = it.size; it.match = c.data.file.patient_match; it.warning = c.data.warning;
    } catch (e) {
      if (e.status === 404 || e.status === 409) it.fileId = null;
      it.status = 'error'; it.error = e.message || 'Lỗi tải lên';
    }
    render();
    onChange?.();
  }
  const start = (it) => sems.current.file(() => run(it));

  async function add(list) {
    const fresh = [];
    for (const f of Array.from(list)) {
      const path = f.webkitRelativePath || f.name;
      const it = { key: `${Date.now()}-${items.current.length}-${Math.random()}`, file: f, name: f.name, path, size: f.size, kind: kindOf(f.name), status: 'queued', done: 0, error: null };
      if (!f.size) Object.assign(it, { status: 'skipped', error: 'Tệp rỗng' });
      else if (JUNK.test(path)) Object.assign(it, { status: 'skipped', error: 'Không phải tệp ảnh, đã bỏ qua' });
      else if (HEIC.test(f.name) || /^image\/hei[cf]/i.test(f.type || '')) Object.assign(it, { status: 'skipped', error: HEIC_MSG });
      else if (it.kind === 'dicom' && (await f.slice(128, 132).text()) !== 'DICM') Object.assign(it, { status: 'skipped', error: 'Không phải tệp DICOM (thiếu chữ ký DICM), đã bỏ qua' });
      items.current.push(it); fresh.push(it);
    }
    render();
    fresh.filter((i) => i.status === 'queued').forEach(start);
  }
  const retryAll = () => items.current.filter((i) => i.status === 'error').forEach(start);

  const all = items.current, ok = all.filter((i) => i.status === 'done'), bad = all.filter((i) => i.status === 'error'), skipped = all.filter((i) => i.status === 'skipped');
  const live = all.filter((i) => i.status !== 'skipped'), total = live.reduce((a, i) => a + i.size, 0), done = live.reduce((a, i) => a + i.done, 0);
  const busy = live.some((i) => i.status === 'uploading' || i.status === 'queued');
  const pick = (e) => { add(e.target.files); e.target.value = ''; };

  return (
    <div data-role="img-uploader">
      <div className={`${s.drop} ${over ? s.over : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (!disabled) add(e.dataTransfer.files); }}>
        <Button variant="pri" icon="upload" disabled={disabled} onClick={() => document.getElementById(`imgf-${orderId}`).click()}>Chọn tệp (DICOM, JPG, PNG, PDF)</Button>
        <Button icon="inbox" disabled={disabled} onClick={() => document.getElementById(`imgd-${orderId}`).click()}>Chọn cả thư mục</Button>
        <span className="muted">hoặc kéo thả vào đây. Ảnh được mã hóa khi lưu.</span>
        <input id={`imgf-${orderId}`} className={s.hidden} type="file" multiple data-role="img-files" aria-label="Chọn tệp ảnh" tabIndex={-1} onChange={pick} />
        <input id={`imgd-${orderId}`} className={s.hidden} type="file" multiple webkitdirectory="" directory="" data-role="img-folder" aria-label="Chọn thư mục ảnh" tabIndex={-1} onChange={pick} />
      </div>
      {all.length > 0 && (
        <>
          <p style={{ margin: '8px 0 4px' }} role="status" aria-live="polite" data-role="img-summary">
            {busy ? 'Đang tải' : 'Đã xử lý'}: <b>{ok.length}</b>/{live.length} tệp ({fmtSize(done)} / {fmtSize(total)})
            {bad.length > 0 && <span className={s.err}> · {bad.length} lỗi</span>}
            {skipped.length > 0 && <span className="muted"> · {skipped.length} tệp bỏ qua</span>}
          </p>
          <div className={`${s.bar} ${bad.length ? s.err : ''}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={total ? Math.round((done / total) * 100) : 0}><i style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></div>
          {bad.length > 0 && <div style={{ marginTop: 8 }}><Button icon="refresh" onClick={retryAll}>Thử lại {bad.length} tệp lỗi</Button></div>}
          <div className={s.items}>
            {all.filter((i) => i.status !== 'done' || i.warning).slice(-200).map((i) => (
              <div className={s.item} key={i.key}>
                <span className={s.name} title={i.path}>{i.path}</span>
                <span>
                  {i.status === 'uploading' && <span className="muted">{Math.round((i.done / i.size) * 100)}%</span>}
                  {i.status === 'queued' && <span className="muted">Chờ</span>}
                  {i.status === 'done' && <Icon name="check" size={14} />}
                  {i.status === 'error' && <Button variant="ghost" icon="refresh" iconSize={14} onClick={() => start(i)}>Thử lại</Button>}
                </span>
                {i.error && <span className={`${s.sub} ${i.status === 'error' ? s.err : 'muted'}`}>{i.error}</span>}
                {i.warning && <span className={`${s.sub} ${s.warn}`}>{i.warning}</span>}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
