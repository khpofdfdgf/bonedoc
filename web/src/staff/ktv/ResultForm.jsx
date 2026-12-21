// Nhập kết quả theo từng chỉ số (xét nghiệm) hoặc mô tả + kết luận (CĐHA). Dùng cho nhập mới (/result) và sửa kết quả đã duyệt (/correct, bắt buộc lý do).
import { useMemo, useState } from 'react';
import { useApi, toast } from '../lib.js';
import { Badge, Btn, Field, Input, Textarea, ask } from '../ui.js';
import {
  FLAG_TEXT, emptyRow, fillFromRef, flagTone, isCritical, refFor, refNames, rowFlag, rowFromServer, rowsError, valuesBody, ageFromYear,
} from './lab.js';

const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

// order: kết quả GET /api/clinical/lab/:id; correct: true = sửa kết quả đã duyệt; onSubmit(body) -> Promise
export default function ResultForm({ order, correct, onSubmit, onCancel }) {
  const imaging = order.category === 'imaging';
  const refsApi = useApi(imaging ? null : '/api/clinical/lab-refs');
  const refs = refsApi.data;
  const age = ageFromYear(order.birth_year);
  const [rows, setRows] = useState(() => (order.values?.length ? order.values.map(rowFromServer) : [emptyRow()]));
  const [description, setDescription] = useState(order.description || '');
  const [conclusion, setConclusion] = useState(order.conclusion || '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const names = useMemo(() => refNames(refs), [refs]);

  const setRow = (i, patch) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  // Gõ/chọn tên chỉ số khớp bảng tham chiếu: điền đơn vị + khoảng theo giới/tuổi của người bệnh, cho tới khi KTV tự sửa các ô khoảng (auto = false)
  const setName = (i, name) => setRows((rs) => rs.map((r, j) => {
    if (j !== i) return r;
    const next = { ...r, name };
    return r.auto ? fillFromRef(next, refFor(refs, name, order.gender, age), true) : next;
  }));
  const setRef = (i, patch) => setRow(i, { ...patch, auto: false });

  const submit = async () => {
    setErr('');
    let body;
    if (imaging) {
      if (!conclusion.trim()) { setErr('CĐHA cần có kết luận'); return; }
      body = { description: description.trim() || undefined, conclusion: conclusion.trim() };
    } else {
      const e = rowsError(rows);
      if (e) { setErr(e); return; }
      body = { values: valuesBody(rows) };
      if (conclusion.trim()) body.conclusion = conclusion.trim();
      const crit = rows.filter((r) => isCritical(rowFlag(r)));
      if (crit.length) {
        const list = crit.map((r) => `${r.name} ${r.value}${r.unit ? ' ' + r.unit : ''}`).join(', ');
        if (!(await ask(`Có giá trị NGUY KỊCH: ${list}. Đã kiểm tra lại mẫu và giá trị vừa nhập? Khi trả kết quả, bác sĩ chỉ định sẽ nhận cảnh báo ngay.`, { title: 'Giá trị nguy kịch', ok: 'Đúng, tiếp tục', cancel: 'Kiểm tra lại', danger: true }))) return;
      }
    }
    if (correct) {
      if (reason.trim().length < 5) { setErr('Cần nêu lý do sửa (ít nhất 5 ký tự)'); return; }
      if (isOffline()) { toast('Cần có mạng để sửa kết quả đã duyệt', true); return; }
      if (!(await ask('Sửa kết quả đã duyệt? Bản cũ được lưu lại cùng lý do; bác sĩ chỉ định có thể nhận cảnh báo mới.', { title: 'Sửa kết quả đã duyệt', ok: 'Lưu bản sửa', danger: true }))) return;
      body.reason = reason.trim();
    }
    setBusy(true);
    try { await onSubmit(body); } catch (e2) { setErr(e2?.message || 'Không lưu được'); } finally { setBusy(false); }
  };

  return (
    <div className="pa-stack" data-ktv="result-form">
      {imaging ? (
        <>
          <Field label="Mô tả"><Textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={4000} /></Field>
          <Field label="Kết luận (bắt buộc)"><Textarea value={conclusion} onChange={(e) => setConclusion(e.target.value)} maxLength={2000} data-f="conclusion" /></Field>
        </>
      ) : (
        <>
          {refsApi.error ? <p className="ktv-msg">Chưa tải được khoảng tham chiếu: tự nhập khoảng khi cần.</p> : null}
          <datalist id="ktv-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
          {rows.map((r, i) => {
            const flag = rowFlag(r);
            const ref = r.ref_low !== '' || r.ref_high !== '' ? `Tham chiếu ${r.ref_low === '' ? '…' : r.ref_low} – ${r.ref_high === '' ? '…' : r.ref_high} ${r.unit || ''}` : '';
            return (
              <div key={i} className={'ktv-row' + (isCritical(flag) ? ' f-bad' : flag && flag !== 'N' ? ' f-warn' : '')} data-ktv="row">
                <div className="ktv-row-top">
                  <Field label="Chỉ số">
                    <Input list="ktv-names" value={r.name} data-f="name" placeholder="vd. glucose" autoComplete="off"
                      onChange={(e) => setName(i, e.target.value)} />
                  </Field>
                  {rows.length > 1 ? <Btn kind="ghost" icon="trash" aria-label="Xóa chỉ số" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} /> : null}
                </div>
                <div className="ktv-row-grid">
                  <Field label="Giá trị" className="ktv-val"><Input inputMode="decimal" value={r.value} data-f="value" onChange={(e) => setRow(i, { value: e.target.value })} /></Field>
                  <Field label="Đơn vị"><Input value={r.unit} onChange={(e) => setRef(i, { unit: e.target.value })} /></Field>
                  <Field label="Cờ"><div className="pa-row" style={{ minHeight: 48 }}>{flag ? <Badge tone={flagTone(flag)}>{FLAG_TEXT[flag]}</Badge> : <span className="pa-muted">—</span>}</div></Field>
                </div>
                <div className="ktv-row-grid">
                  <Field label="Thấp nhất"><Input inputMode="decimal" value={r.ref_low} onChange={(e) => setRef(i, { ref_low: e.target.value })} /></Field>
                  <Field label="Cao nhất"><Input inputMode="decimal" value={r.ref_high} onChange={(e) => setRef(i, { ref_high: e.target.value })} /></Field>
                  <div className="ktv-ref">{ref}</div>
                </div>
              </div>
            );
          })}
          <Btn kind="secondary" icon="plus" onClick={() => setRows((rs) => [...rs, emptyRow()])}>Thêm chỉ số</Btn>
          <Field label="Kết luận (nếu có)"><Textarea value={conclusion} onChange={(e) => setConclusion(e.target.value)} maxLength={2000} /></Field>
        </>
      )}
      {correct ? <Field label="Lý do sửa (bắt buộc)"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} data-f="reason" /></Field> : null}
      {err ? <p className="ktv-msg bad" role="alert">{err}</p> : null}
      <div className="pa-row">
        <Btn busy={busy} icon="save" onClick={submit} data-act="save">{correct ? 'Lưu bản sửa' : 'Lưu kết quả'}</Btn>
        <Btn kind="secondary" onClick={onCancel}>Hủy</Btn>
      </div>
    </div>
  );
}
