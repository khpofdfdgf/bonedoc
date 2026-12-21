// Điều dưỡng: nhập sinh hiệu cho một lượt khám (dd_vitals?visit=ID). Mất mạng: kiểm khoảng giá trị trên máy,
// hỏi xác nhận, rồi xếp hàng vào hộp thư đi (khóa vitals:<mã bệnh án>, nhãn không chứa giá trị).
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, go, toast, useApi, useAction, cx } from '../lib.js';
import { Screen, Section, Load, Btn, Badge, Item, Sheet, Field, Input, ask, Icon } from '../ui.js';
import { send } from '../../lib/outbox.js';
import { Ident, stt } from '../dd/common.jsx';
import { KEYS, LABELS, RANGES, checkVitals, derive, fromForm, issueText, parseNum } from '../dd/vitals.js';

export const roles = ['nurse'];
export const tab = 'dd_queue';

const FLAG_TEXT = { temp: 'Nhiệt độ bất thường', spo2: 'SpO2 thấp', pulse: 'Mạch bất thường', bp: 'Huyết áp cao' };
const BP_TEXT = { elevated: 'Huyết áp hơi cao', high: 'Huyết áp cao', crisis: 'Huyết áp rất cao' };
const toStr = (n) => (n == null ? '' : String(n));
const useOnline = () => {
  const [on, setOn] = useState(() => navigator.onLine !== false);
  useEffect(() => {
    const u = () => setOn(true), d = () => setOn(false);
    window.addEventListener('online', u); window.addEventListener('offline', d);
    return () => { window.removeEventListener('online', u); window.removeEventListener('offline', d); };
  }, []);
  return on;
};

export default function DdVitals({ params }) {
  const visit = Number(params.visit);
  const st = useApi(visit ? `/api/m/dd/visits/${visit}` : null);
  const [openErr, setOpenErr] = useState(null);
  const opened = useRef(null);
  // Mở bệnh án của lượt (cần mạng) nếu chưa có
  useEffect(() => {
    const d = st.data;
    if (!d || d.encounter_id != null || opened.current === visit) return;
    opened.current = visit;
    api(`/api/clinical/visits/${visit}/open`, 'POST', {}, { quiet: true }).then(() => st.reload(), (e) => { opened.current = null; setOpenErr(e.message || 'Không mở được lượt khám'); });
  }, [st.data, visit]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Screen title="Sinh hiệu" back="dd_queue">
      {!visit ? <Item icon="alert-triangle" title="Thiếu lượt khám" sub="Mở từ danh sách bệnh nhân." href="#dd_queue" /> : openErr && st.data?.encounter_id == null ? (
        <div className="pa-error" role="alert"><Icon name="alert-triangle" size={28} /><p>{navigator.onLine === false ? 'Cần có mạng để mở lượt khám lần đầu.' : openErr}</p>
          <Btn kind="secondary" onClick={() => { setOpenErr(null); opened.current = null; st.reload(); }}>Thử lại</Btn></div>
      ) : (
        <Load s={st}>{(d) => (d.encounter_id == null ? <p className="pa-muted">Đang mở lượt khám...</p> : <Form key={d.encounter_id} d={d} />)}</Load>
      )}
    </Screen>
  );
}

function Form({ d }) {
  const online = useOnline();
  const [form, setForm] = useState(() => Object.fromEntries(KEYS.map((k) => [k, toStr(d.vitals[k])])));
  const [allergyOpen, setAllergyOpen] = useState(false);
  const [allergy, setAllergy] = useState('');
  const [allergyNow, setAllergyNow] = useState(d.allergy || '');
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v.replace(/[^\d.,]/g, '') }));
  const parsed = useMemo(() => Object.fromEntries(KEYS.map((k) => [k, parseNum(form[k])])), [form]);
  const dv = useMemo(() => derive(Object.fromEntries(Object.entries(parsed).filter(([, v]) => v != null && !Number.isNaN(v)))), [parsed]);
  const live = useMemo(() => checkVitals(Object.fromEntries(Object.entries(parsed).filter(([, v]) => v != null))), [parsed]);
  const badKey = (k) => parsed[k] != null && (Number.isNaN(parsed[k]) || parsed[k] < RANGES[k][0] || parsed[k] > RANGES[k][1]);
  const label = `Sinh hiệu - số ${stt(d)}`;

  const [save, saving] = useAction(async () => {
    const bad = KEYS.filter((k) => Number.isNaN(parsed[k]));
    if (bad.length) { toast('Không phải số: ' + bad.map((k) => LABELS[k]).join(', '), true); return; }
    const vals = fromForm(form);
    const body = {};
    for (const k of KEYS) { if (k in vals) body[k] = vals[k]; else if (d.vitals[k] != null) body[k] = null; }
    if (!Object.keys(body).length) { toast('Chưa nhập chỉ số nào', true); return; }
    const merged = {};
    for (const k of KEYS) { const v = k in body ? body[k] : d.vitals[k]; if (v != null) merged[k] = v; }
    const issues = checkVitals(merged);
    let confirm = false;
    if (issues.length) {
      const yes = await ask(`Kiểm tra lại với người bệnh: ${issues.map(issueText).join('; ')}. Vẫn lưu các giá trị này?`, { title: 'Giá trị bất thường', ok: 'Vẫn lưu', cancel: 'Sửa lại', danger: true });
      if (!yes) return;
      confirm = true;
    }
    const url = `/api/clinical/encounters/${d.encounter_id}/vitals`, key = `vitals:${d.encounter_id}`;
    let r = await send({ method: 'PUT', url, body: confirm ? { ...body, confirm: true } : body, key, label });
    if (!r.queued && r.data?.needs_confirmation) {   // máy chủ thấy bất thường mà máy mình không thấy (ngưỡng đổi): hỏi lại
      const yes = await ask(`Máy chủ báo: ${(r.data.issues || []).map(issueText).join('; ')}. Vẫn lưu các giá trị này?`, { title: 'Giá trị bất thường', ok: 'Vẫn lưu', cancel: 'Sửa lại', danger: true });
      if (!yes) return;
      r = await send({ method: 'PUT', url, body: { ...body, confirm: true }, key, label });
    }
    toast(r.queued ? 'Đã lưu trên máy, sẽ gửi khi có mạng' : 'Đã lưu sinh hiệu');
    go('dd_queue');
  });

  const [saveAllergy, savingAllergy] = useAction(async () => {
    const text = allergy.trim();
    if (text.length < 2) { toast('Nhập tên thuốc/chất gây dị ứng', true); return; }
    if (navigator.onLine === false) { toast('Cần có mạng để ghi dị ứng', true); return; }
    if (!(await ask(`Ghi dị ứng "${text}" vào hồ sơ của ${d.full_name}? Dị ứng đã ghi sẽ có hiệu lực ngay cho đơn thuốc.`, { title: 'Ghi dị ứng', ok: 'Ghi vào hồ sơ' }))) return;
    const r = await api(`/api/clinical/encounters/${d.encounter_id}/allergy`, 'POST', { text });
    setAllergyNow(r.allergy || text); setAllergy(''); setAllergyOpen(false);
    toast('Đã ghi dị ứng');
  });

  if (d.locked) return <><Ident p={d} /><div className="dd-warn" role="status">Bệnh án đã khóa, không sửa sinh hiệu ở đây.</div></>;
  const flags = [...(dv.flags || []).filter((f) => f !== 'bp').map((f) => FLAG_TEXT[f]), ...(dv.bp_class && dv.bp_class !== 'normal' ? [BP_TEXT[dv.bp_class]] : [])];
  return (
    <>
      <Ident p={d} />
      {allergyNow ? <div className="dd-allergy" role="note"><Icon name="alert-triangle" size={18} /><span>Dị ứng: {allergyNow}</span></div> : null}
      {!online ? <div className="dd-offline" role="status">Đang mất mạng: sinh hiệu sẽ lưu trên máy và tự gửi khi có mạng.</div> : null}
      <Section title="Sinh hiệu">
        <div className="dd-vgrid">
          {KEYS.map((k) => {
            const flagged = badKey(k);
            return (
              <label key={k} className={cx('dd-vf', flagged && 'bad')}>
                <span className="dd-vf-label">{LABELS[k]} <span className="dd-vf-unit">({RANGES[k][2]})</span></span>
                <input className="dd-num" inputMode="decimal" autoComplete="off" name={k} aria-label={`${LABELS[k]} (${RANGES[k][2]})`}
                  value={form[k]} onChange={(e) => set(k, e.target.value)} placeholder="—" />
                <span className="dd-vf-hint">{flagged ? (Number.isNaN(parsed[k]) ? 'Không phải số' : `Ngoài khoảng ${RANGES[k][0]}-${RANGES[k][1]}`) : ''}</span>
              </label>
            );
          })}
        </div>
        <div className="dd-derived" aria-live="polite">
          {dv.bmi != null ? <Badge tone="info">BMI {dv.bmi}</Badge> : null}
          {flags.map((t) => <Badge key={t} tone="warn">{t}</Badge>)}
        </div>
        {live.length ? <div className="dd-warn" role="alert">Có giá trị ngoài khoảng hợp lý, cần xác nhận khi lưu:<ul>{live.map((s) => <li key={s}>{issueText(s)}</li>)}</ul></div> : null}
      </Section>
      <Section title="Dị ứng">
        <Item icon="plus" title="Ghi dị ứng phát hiện khi hỏi bệnh" sub={online ? 'Thuốc hoặc chất bệnh nhân khai bị dị ứng' : 'Cần có mạng'} onClick={() => setAllergyOpen(true)} />
      </Section>
      <div className="pa-sticky-foot"><Btn busy={saving} icon="save" onClick={save}>Lưu sinh hiệu</Btn></div>
      <Sheet open={allergyOpen} title="Ghi dị ứng" onClose={() => setAllergyOpen(false)}
        footer={<><Btn kind="secondary" onClick={() => setAllergyOpen(false)}>Đóng</Btn><Btn busy={savingAllergy} onClick={saveAllergy}>Ghi dị ứng</Btn></>}>
        <Field label="Thuốc/chất gây dị ứng" hint="Ví dụ: Penicillin, hải sản">
          <Input value={allergy} maxLength={200} onChange={(e) => setAllergy(e.target.value)} placeholder="Tên thuốc hoặc chất" />
        </Field>
      </Sheet>
    </>
  );
}
