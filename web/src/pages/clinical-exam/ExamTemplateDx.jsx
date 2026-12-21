// Khám theo hệ cơ quan, mẫu bệnh án chuyên khoa (+ sao chép từ lượt khám trước), chẩn đoán ICD-10.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { date } from '../../lib/format.js';
import { Button, Card, Field, Tag, toast } from '../../ui/index.js';
import { A, useSearch } from './common.js';
import s from './exam.module.css';

// ---- Khám lâm sàng theo hệ cơ quan
export function SystemsCard({ lock, sys, exam, setExam }) {
  const setText = (k, text) => {
    const o = { ...exam };
    const sy = sys.find((z) => z.key === k);
    if (text.trim()) o[k] = { normal: text === sy.normal, text }; else delete o[k];
    setExam(o);
  };
  return (
    <Card title="Khám lâm sàng theo hệ cơ quan" icon="stethoscope">
      {!lock && (
        <div className="toolbar">
          <Button icon="check" onClick={() => setExam(Object.fromEntries(sys.map((x) => [x.key, { normal: true, text: x.normal }])))}>Tất cả bình thường</Button>
          <Button variant="ghost" icon="x" onClick={() => setExam({})}>Xóa phần khám</Button>
          <span className="muted">Phần sửa khác mẫu chuẩn được đánh dấu "khác chuẩn".</span>
        </div>
      )}
      <div className="table-wrap">
        <table>
          <thead><tr><th className={s.sysName} style={{ position: 'static' }}>Hệ cơ quan</th><th style={{ position: 'static' }}>Nhận xét</th><th style={{ width: 110, position: 'static' }} /></tr></thead>
          <tbody>
            {sys.map((x) => {
              const v = exam[x.key];
              const changed = v && v.text && v.text !== x.normal;
              return (
                <tr key={x.key}>
                  <td><b>{x.name}</b></td>
                  <td><input value={v?.text ?? ''} placeholder={x.normal} style={{ width: '100%' }} disabled={lock} aria-label={`Khám ${x.name}`} onChange={(ev) => setText(x.key, ev.target.value)} /></td>
                  <td>
                    {changed ? <Tag tone="warn">khác chuẩn</Tag> : v?.text ? <Tag tone="ok">bình thường</Tag> : null}
                    {!lock && <Button variant="ghost" icon="check" iconSize={14} iconOnly title={`Điền bình thường: ${x.name}`} onClick={() => setExam({ ...exam, [x.key]: { normal: true, text: x.normal } })} />}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

// ---- Mẫu bệnh án chuyên khoa
function CopyPrev({ patientId, encId, saveAll, onCopied }) {
  const [prev, setPrev] = useState(null);
  const [src, setSrc] = useState('');
  const [fields, setFields] = useState({ history: true, exam: true, form_data: false });
  const load = async () => {
    try {
      const r = await api(`${A}/records/${patientId}`);
      const list = r.encounters.filter((x) => x.id !== encId);
      setPrev(list);
      setSrc(list[0] ? String(list[0].id) : '');
    } catch { /* api đã hiện toast */ }
  };
  const copy = async () => {
    try {
      await saveAll(true);
      await api(`${A}/encounters/${encId}/copy-from`, 'POST', { source_id: Number(src), fields: Object.keys(fields).filter((k) => fields[k]) });
      toast('Đã sao chép; hãy rà soát nội dung');
      onCopied();
    } catch { /* api đã hiện toast */ }
  };
  return (
    <>
      <div className="toolbar"><Button variant="ghost" icon="repeat" onClick={load}>Sao chép từ lượt khám trước</Button></div>
      {prev && !prev.length && <p className="muted">Bệnh nhân chưa có lượt khám trước.</p>}
      {prev && prev.length > 0 && (
        <>
          <div className="toolbar">
            <select value={src} onChange={(ev) => setSrc(ev.target.value)} aria-label="Lượt khám nguồn">
              {prev.map((x) => <option key={x.id} value={x.id}>{date(x.registered_at)} — {x.dx_primary_text || x.reason || ''}</option>)}
            </select>
            {[['history', 'Bệnh sử'], ['exam', 'Khám lâm sàng'], ['form_data', 'Dữ liệu mẫu']].map(([k, l]) => (
              <label key={k} className={s.inline}><input type="checkbox" checked={fields[k]} onChange={(ev) => setFields({ ...fields, [k]: ev.target.checked })} /> {l}</label>
            ))}
            <Button variant="pri" onClick={copy}>Sao chép</Button>
          </div>
          <p className="muted" style={{ marginTop: 0 }}>Nội dung sao chép được đánh dấu và phải rà soát trước khi kết thúc khám.</p>
        </>
      )}
    </>
  );
}

export function TemplateCard({ lock, tpls, tpl, setTpl, form, setForm, patientId, encId, saveAll, onCopied }) {
  const choose = (id) => {
    const t = tpls.find((x) => String(x.id) === id);
    setTpl(t ? { id: t.id, name: t.name, specialty: t.specialty, version: t.version, fields: t.fields } : null);   // giữ nguyên dữ liệu đã nhập ở trường trùng
  };
  const set = (f, v) => {
    const o = { ...form };
    if (v === '') delete o[f.key]; else o[f.key] = v;
    setForm(o);
  };
  return (
    <Card title="Mẫu bệnh án chuyên khoa" icon="clipboard-list">
      <div className="toolbar">
        <select value={tpl?.id ?? ''} disabled={lock} onChange={(ev) => choose(ev.target.value)} aria-label="Mẫu bệnh án">
          <option value="">— Không dùng mẫu —</option>
          {tpls.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </div>
      {!lock && <CopyPrev patientId={patientId} encId={encId} saveAll={saveAll} onCopied={onCopied} />}
      <div className="form-grid">
        {!tpl && <p className="muted" style={{ gridColumn: '1/-1', margin: 0 }}>Chọn một mẫu để nhập theo chuyên khoa. Dữ liệu đã nhập ở trường trùng giữa các mẫu được giữ nguyên khi đổi mẫu.</p>}
        {tpl && tpl.fields.map((f) => {
          const val = form[f.key] ?? '';
          const on = (ev) => set(f, ev.target.value);
          return (
            <Field key={f.key} label={f.label}>
              {f.type === 'select' ? (
                <select value={String(val)} disabled={lock} onChange={on}>
                  <option value="" />
                  {(f.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : f.type === 'textarea' ? <textarea rows={2} value={val} disabled={lock} onChange={on} />
                : <input type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'} step="any" value={val} disabled={lock} onChange={on} />}
            </Field>
          );
        })}
      </div>
    </Card>
  );
}

// ---- Chẩn đoán ICD-10
function IcdPicker({ placeholder, onPick, label }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState(null);
  useSearch(q.trim(), async (t) => {
    if (t.length < 2) { setRes(null); return; }
    try { setRes(await api(`${A}/icd10?q=${encodeURIComponent(t)}`, 'GET', undefined, { quiet: true })); } catch { setRes(null); }
  }, 200);
  return (
    <>
      <input value={q} onChange={(ev) => setQ(ev.target.value)} placeholder={placeholder} style={{ width: '100%' }} autoComplete="off" aria-label={label} />
      {res && (res.length ? (
        <div className={s.pick}>
          {res.slice(0, 8).map((x) => (
            <button key={x.code} type="button" className={`ghost ${s.pickBtn}`} onClick={() => { onPick({ icd: x.code, text: x.name }); setQ(''); setRes(null); }}>
              <b>{x.code}</b> — {x.name}
            </button>
          ))}
        </div>
      ) : <p className="muted">Không thấy mã phù hợp</p>)}
    </>
  );
}

export function DiagnosisCard({ lock, dx, sec, patch }) {
  return (
    <Card title="Chẩn đoán ICD-10" icon="file-medical">
      <div className={s.dx}>
        <div>
          <div className="muted">Chẩn đoán chính (bắt buộc để hoàn tất khám)</div>
          {dx.icd ? (
            <p style={{ margin: '4px 0' }}>
              <Tag tone="ok" style={{ fontSize: 14 }}><b>{dx.icd}</b> {dx.text}</Tag>{' '}
              {!lock && <Button variant="ghost" iconOnly icon="x" iconSize={14} title="Bỏ chẩn đoán chính" onClick={() => patch({ dx: { icd: '', text: '' } })} />}
            </p>
          ) : <p className="muted" style={{ margin: '4px 0' }}>Chưa chọn</p>}
          {!lock && <IcdPicker label="Chẩn đoán chính" placeholder="Gõ mã hoặc tên bệnh, ví dụ: tăng huyết áp" onPick={(x) => patch({ dx: x, sec: sec.filter((y) => y.icd !== x.icd) })} />}
        </div>
        <div>
          <div className="muted">Chẩn đoán kèm theo</div>
          {sec.map((x, i) => (
            <p key={x.icd} style={{ margin: '4px 0' }}>
              <Tag><b>{x.icd}</b> {x.text}</Tag>{' '}
              {!lock && <Button variant="ghost" iconOnly icon="x" iconSize={14} title={`Bỏ chẩn đoán kèm theo ${x.icd}`} onClick={() => patch({ sec: sec.filter((_, j) => j !== i) })} />}
            </p>
          ))}
          {!lock && <IcdPicker label="Chẩn đoán kèm theo" placeholder="Thêm chẩn đoán kèm theo" onPick={(x) => { if (x.icd !== dx.icd && !sec.some((y) => y.icd === x.icd)) patch({ sec: [...sec, x] }); }} />}
        </div>
      </div>
    </Card>
  );
}
