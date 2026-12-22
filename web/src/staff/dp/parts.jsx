// Thành phần của app Đọc phim (không phải màn hình: thư mục con không tự đăng ký).
// Dữ liệu bệnh nhân chỉ nằm trong bộ nhớ của màn hình đang mở (không ghi ra máy, không ghi nhật ký).
import { useEffect, useState } from 'react';
import { api, clinic, dmy } from '../lib.js';
import { Empty, Spinner, ErrorView, Badge, Textarea, Toggle, Select, Field } from '../ui.js';
import DicomViewer from '../../ui/dicom/DicomViewer.jsx';
import { GENDER } from '../lib.js';
import { LIMITS } from './lib.js';
import './dp.css';

export const REMIND = 'Đọc trên điện thoại: chỉ dùng khi màn hình đủ sáng, phóng to đủ; ca khó hãy đọc trên máy trạm.';

// Nhận diện người bệnh 2 yếu tố trở lên: họ tên + ngày/năm sinh + mã ca hoặc mã bệnh nhân, cỡ chữ lớn.
export function Who({ head, title, children }) {
  const born = head.dob ? dmy(head.dob) : head.year;
  return (
    <div className="dp-who" role="group" aria-label="Nhận diện người bệnh" data-role="dp-who">
      <div className="dp-who-name">{head.name || '(không rõ tên)'}</div>
      <div className="dp-who-meta">
        <span>Sinh {born || '—'}{GENDER[head.gender] ? ` · ${GENDER[head.gender]}` : ''}</span>
        {head.patientCode ? <span>Mã BN {head.patientCode}</span> : null}
        {head.code ? <span>Mã ca {head.code}</span> : null}
      </div>
      {title ? <div className="dp-who-title">{title}</div> : null}
      {children}
    </div>
  );
}

async function loadBuffer(url) {
  const h = { 'X-Requested-With': 'clinic' };
  const c = clinic();
  if (c) h['X-Clinic'] = c;
  const r = await fetch(url, { credentials: 'same-origin', headers: h });
  if (!r.ok) throw new Error(`Không tải được ảnh (${r.status})`);
  return r.arrayBuffer();
}

// Xem ảnh toàn màn hình. getSeries() -> Promise<series[]> của DicomViewer. Ảnh chỉ nằm trong bộ nhớ trình duyệt.
export function FullViewer({ title, getSeries, onClose }) {
  const [st, setSt] = useState({ loading: true });
  useEffect(() => {
    let live = true;
    Promise.resolve().then(getSeries).then((series) => { if (live) setSt({ series }); }, (error) => { if (live) setSt({ error }); });
    return () => { live = false; };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const h = Math.max(300, (typeof window !== 'undefined' ? window.innerHeight : 800) - 52 - 58);
  return (
    <div className="dp-full" role="dialog" aria-modal="true" aria-label="Xem ảnh toàn màn hình" data-role="dp-full">
      <div className="dp-full-head"><b>{title || 'Xem ảnh'}</b><button type="button" onClick={onClose} data-role="dp-full-close">Đóng</button></div>
      <div className="dp-full-body" data-role="dp-viewer">
        {st.loading ? <Spinner label="Đang tải ảnh..." />
          : st.error ? <ErrorView error={st.error} />
            : !st.series?.length ? <Empty icon="camera" title="Chưa có ảnh" text="Ca này chưa có ảnh sẵn sàng để xem." />
              : <DicomViewer series={st.series} load={loadBuffer} height={h} />}
      </div>
      <div className="dp-full-foot">{REMIND}</div>
    </div>
  );
}

export const ptlSeries = async (id) => {
  const r = await api(`/api/imaging/ptl/orders/${id}/series`, 'GET', undefined, { quiet: true });
  return (r.series || []).map((s, i) => ({ ...s, key: `p${id}-${s.key ?? i}` }));
};

// Biểu mẫu báo cáo: mẫu theo loại chụp, mô tả, kết luận, nguy kịch (bật thì bắt buộc ghi đã báo cho ai).
// value: { description, conclusion, critical, critical_note, template_key }; errors: từ checkReport.
export function ReportForm({ value, onChange, templates, errors = {}, disabled, confirmReplace }) {
  const set = (k, v) => onChange({ ...value, [k]: v });
  const pick = async (key) => {
    const t = templates.find((x) => x.key === key);
    if (!t) { set('template_key', ''); return; }
    const dirty = (value.description || value.conclusion) && (value.description !== t.description || value.conclusion !== t.conclusion);
    if (dirty && confirmReplace && !(await confirmReplace())) return;
    onChange({ ...value, template_key: key, description: t.description, conclusion: t.conclusion });
  };
  return (
    <div className="pa-stack" data-role="dp-form">
      {templates.length ? (
        <Field label="Mẫu báo cáo">
          <Select value={value.template_key || ''} disabled={disabled} onChange={(e) => pick(e.target.value)} placeholder="Không dùng mẫu" data-role="dp-template"
            options={templates.map((t) => ({ value: t.key, label: t.label }))} />
        </Field>
      ) : null}
      <Field label="Mô tả hình ảnh" error={errors.description} hint={`${(value.description || '').length}/${LIMITS.description[1]}`}>
        <Textarea className="pa-input dp-textarea" rows={7} disabled={disabled} value={value.description || ''} data-role="dp-desc" maxLength={LIMITS.description[1]} onChange={(e) => set('description', e.target.value)} />
      </Field>
      <Field label="Kết luận" error={errors.conclusion}>
        <Textarea className="pa-input dp-textarea short" rows={3} disabled={disabled} value={value.conclusion || ''} data-role="dp-concl" maxLength={LIMITS.conclusion[1] - 120} onChange={(e) => set('conclusion', e.target.value)} />
      </Field>
      <div className={value.critical ? 'dp-crit' : undefined}>
        <Toggle checked={!!value.critical} disabled={disabled} label="Kết quả nguy kịch" sub="Cần báo ngay cho bác sĩ chỉ định / người phụ trách" onChange={(on) => set('critical', on)} />
        {value.critical ? (
          <Field label="Đã báo cho ai, lúc nào? (bắt buộc)" error={errors.critical_note}>
            <Textarea className="pa-input dp-textarea short" rows={2} disabled={disabled} value={value.critical_note || ''} data-role="dp-critnote" maxLength={300} placeholder="Vd: Đã gọi BS. Nguyễn A lúc 14:05"
              onChange={(e) => set('critical_note', e.target.value)} />
          </Field>
        ) : null}
      </div>
    </div>
  );
}

// Báo cáo đã ký: chỉ đọc + người ký, CCHN, mã băm/chữ ký rút gọn.
export function SignedView({ x, hashText }) {
  return (
    <div className="pa-stack" data-role="dp-signed">
      <div className="dp-note dp-done-ok"><Badge tone="ok">Đã ký</Badge> Báo cáo đã ký, không sửa trực tiếp (phòng khám trả ca về nếu cần sửa).</div>
      <Field label="Mô tả hình ảnh"><p className="dp-text">{x.report.description}</p></Field>
      <Field label="Kết luận"><p className="dp-text">{x.report.conclusion}</p></Field>
      {x.report.critical ? <div className="dp-crit"><b>Nguy kịch.</b> {x.report.critical_note}</div> : null}
      <dl className="dp-sign">
        {x.signerName ? <><dt>Người ký</dt><dd>{x.signerName}</dd></> : null}
        {x.signerLicense ? <><dt>CCHN</dt><dd>{x.signerLicense}</dd></> : null}
        {x.signedAt ? <><dt>Lúc</dt><dd>{x.signedAt}</dd></> : null}
        {hashText ? <><dt>Mã băm / chữ ký (mô phỏng)</dt><dd data-role="dp-hash">{hashText}</dd></> : null}
      </dl>
    </div>
  );
}

