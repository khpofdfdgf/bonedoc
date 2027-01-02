// Tiếp tân: đăng ký nhanh bệnh nhân mới (tối thiểu), điền sẵn từ CCCD vừa quét hoặc từ lịch đặt online.
// API: POST /api/reception/patients (consent bắt buộc; trùng hồ sơ -> created:false + duplicates, gửi confirm_new để vẫn tạo).
// Dữ liệu CCCD chuyển sang đây CHỈ trong bộ nhớ (tt/util.js), không qua địa chỉ hay bộ nhớ trình duyệt.
import { useEffect, useState } from 'react';
import { go, raw, today, useApi, ageGender } from '../lib.js';
import { Btn, Card, Check, Chips, Field, Input, Screen, Section } from '../ui.js';
import { ageFrom, takeHandoff } from '../tt/util.js';
import '../tt/tt.css';

export const roles = ['receptionist'];
export const tab = 'tt_checkin';

const GENDERS = [{ value: 'female', label: 'Nữ' }, { value: 'male', label: 'Nam' }, { value: 'other', label: 'Khác' }];
const ID_TYPES = [{ value: 'cccd', label: 'CCCD' }, { value: 'cmnd', label: 'CMND' }, { value: 'passport', label: 'Hộ chiếu' }];
const MINOR = 16;

export default function TtRegister({ params }) {
  const apptId = params.appt ? Number(params.appt) : null;
  const appt = useApi(apptId ? `/api/reception/appointments/${apptId}` : null);
  const [f, setF] = useState({ full_name: '', dob: '', gender: '', phone: '', id_type: 'cccd', id_number: '', address: '', guardian_name: '', guardian_phone: '' });
  const [yearOnly, setYearOnly] = useState(false);
  const [cccd, setCccd] = useState(null);
  const [consent, setConsent] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [dups, setDups] = useState(null);
  const set = (k, v) => setF((o) => ({ ...o, [k]: v }));

  useEffect(() => {
    const h = takeHandoff();
    if (h?.cccd) {
      setCccd(h.cccd);
      setF((o) => ({ ...o, full_name: h.cccd.full_name || '', dob: h.cccd.dob || '', gender: h.cccd.gender || '', address: h.cccd.address || '', id_type: h.cccd.id_type || 'cccd', id_number: h.cccd.id_number || '' }));
    }
  }, []);
  useEffect(() => {
    const a = appt.data;
    if (!a || a.patient_id) return;
    setF((o) => ({ ...o, full_name: o.full_name || a.guest_name || '', phone: o.phone || a.guest_phone || '', dob: o.dob || a.guest_dob || '' }));
    if (a.guest_dob && String(a.guest_dob).length === 4) setYearOnly(true);
  }, [appt.data]);

  const age = ageFrom(f.dob);
  const minor = age != null && age < MINOR;
  const ok = f.full_name.trim() && f.dob && f.gender && (f.phone.trim() || f.id_number.trim()) && consent;

  const submit = async (confirmNew) => {
    setErr(''); setBusy(true);
    try {
      const body = { full_name: f.full_name.trim(), dob: f.dob, gender: f.gender, phone: f.phone.trim() || undefined, address: f.address.trim() || undefined, consent: true, marketing_consent: marketing || undefined };
      if (minor) { body.guardian_name = f.guardian_name.trim(); body.guardian_phone = f.guardian_phone.trim(); }
      if (f.id_number.trim()) { body.id_number = f.id_number.trim(); body.id_type = f.id_type || 'cccd'; if (cccd?.id_issued_date) body.id_issued_date = cccd.id_issued_date; }
      if (confirmNew) body.confirm_new = true;
      const r = await raw('/api/reception/patients', 'POST', body);
      if (!r.ok) { setErr(r.data?.error || `Không đăng ký được (${r.status})`); return; }
      if (r.data.created === false) { setDups(r.data.duplicates || []); return; }
      if (apptId) go('tt_appt', { id: apptId, pid: r.data.id });
      else go('tt_patient', { id: r.data.id, reg: 1 });
    } catch (e) { setErr(e.message || 'Không đăng ký được'); } finally { setBusy(false); }
  };

  return (
    <Screen title="Đăng ký bệnh nhân mới" back={apptId ? 'tt_appt?id=' + apptId : 'tt_checkin'}>
      {cccd ? <Card tone="ok"><p>Đã điền từ CCCD đã quét. Kiểm tra lại với giấy tờ.</p></Card> : null}
      {dups ? (
        <Card tone="warn" data-dups>
          <b>Có thể đã có hồ sơ</b>
          <div className="tt-dup">
            {dups.map((d) => (
              <div key={d.id} className="pa-row-between">
                <span><b>{d.full_name}</b> · {d.code}<br /><span className="pa-muted">{d.reason}{d.phone ? ' · ' + d.phone : ''}</span></span>
                <Btn kind="secondary" onClick={() => go('tt_patient', { id: d.id })}>Dùng hồ sơ này</Btn>
              </div>
            ))}
            <Btn kind="ghost" busy={busy} onClick={() => submit(true)}>Không trùng, vẫn tạo mới</Btn>
          </div>
        </Card>
      ) : null}
      <Section title="Thông tin">
        <form className="pa-stack" onSubmit={(e) => { e.preventDefault(); if (ok) submit(false); }}>
          <Field label="Họ và tên *"><Input value={f.full_name} onChange={(e) => set('full_name', e.target.value)} autoComplete="off" maxLength={120} aria-label="Họ và tên" /></Field>
          <Field label={yearOnly ? 'Năm sinh *' : 'Ngày sinh *'}>
            {yearOnly
              ? <Input value={f.dob} inputMode="numeric" maxLength={4} placeholder="1990" onChange={(e) => set('dob', e.target.value.replace(/\D/g, '').slice(0, 4))} aria-label="Năm sinh" />
              : <Input type="date" value={f.dob} max={today()} onChange={(e) => set('dob', e.target.value)} aria-label="Ngày sinh" />}
          </Field>
          <Check checked={yearOnly} onChange={(v) => { setYearOnly(v); set('dob', ''); }}>Chỉ biết năm sinh</Check>
          <Field label="Giới tính *"><Chips options={GENDERS} value={f.gender} onChange={(v) => set('gender', v)} label="Giới tính" /></Field>
          <Field label="Số điện thoại (hoặc Số giấy tờ) *"><Input value={f.phone} inputMode="tel" onChange={(e) => set('phone', e.target.value)} maxLength={20} aria-label="Số điện thoại" /></Field>
          <Field label="Loại giấy tờ"><Chips options={ID_TYPES} value={f.id_type} onChange={(v) => set('id_type', v)} label="Loại giấy tờ" /></Field>
          <Field label="Số giấy tờ (hoặc SĐT) *"><Input value={f.id_number} onChange={(e) => set('id_number', e.target.value)} maxLength={20} placeholder="CCCD 12 số / CMND / Hộ chiếu" aria-label="Số giấy tờ" /></Field>
          <p className="pa-muted">Bắt buộc nhập ít nhất 1 trong 2: Số điện thoại hoặc Số giấy tờ.</p>
          <Field label="Địa chỉ"><Input value={f.address} onChange={(e) => set('address', e.target.value)} maxLength={300} aria-label="Địa chỉ" /></Field>
          {minor ? (
            <>
              <p className="tt-warn">Dưới {MINOR} tuổi ({ageGender(f.dob, f.gender)}): cần người giám hộ.</p>
              <Field label="Họ tên người giám hộ *"><Input value={f.guardian_name} onChange={(e) => set('guardian_name', e.target.value)} maxLength={120} /></Field>
              <Field label="SĐT người giám hộ *"><Input value={f.guardian_phone} inputMode="tel" onChange={(e) => set('guardian_phone', e.target.value)} maxLength={20} /></Field>
            </>
          ) : null}
          <div className="tt-check"><Check checked={consent} onChange={setConsent}>Đã ghi nhận đồng ý xử lý dữ liệu cá nhân của bệnh nhân (đã giải thích mục đích)</Check></div>
          <Check checked={marketing} onChange={setMarketing}>Đồng ý nhận tin tiếp thị (không bắt buộc)</Check>
          {err ? <p className="tt-err" role="alert">{err}</p> : null}
          <Btn type="submit" block icon="user-plus" busy={busy} disabled={!ok}>Đăng ký</Btn>
        </form>
      </Section>
    </Screen>
  );
}
