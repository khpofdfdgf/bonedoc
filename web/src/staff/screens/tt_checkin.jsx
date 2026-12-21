// Tiếp tân: check-in bằng quét mã (lịch hẹn, mã bệnh nhân, CCCD) hoặc gõ mã; tìm nhanh bệnh nhân.
// API: POST /api/reception/scan (phân loại nội dung quét), POST /api/reception/appointments/:id/checkin (id_checked), GET /api/reception/patients?q=
import { useState } from 'react';
import Scanner from '../../ui/scan/Scanner.jsx';
import { go, raw, ageGender, dmy } from '../lib.js';
import { Badge, Btn, Card, Item, Screen, Section } from '../ui.js';
import CheckinPanel from '../tt/CheckinPanel.jsx';
import PatientPicker from '../tt/PatientPicker.jsx';
import { APPT_ST, SRC, hhmm, setHandoff } from '../tt/util.js';
import '../tt/tt.css';

export const roles = ['receptionist'];

function Result({ r, onReset }) {
  if (r.type === 'appointment') {
    const a = r.appointment, [tone, label] = APPT_ST[a.status] || ['muted', a.status];
    return (
      <Card data-result="appointment">
        <div className="tt-who">
          <span className="pa-muted">Lịch hẹn {a.code}</span>
          <span className="tt-name">{a.patient_name || 'Khách đặt lịch'}</span>
          <span className="tt-sub">{dmy(a.start_at)} {hhmm(a.start_at)} · {a.doctor_name || '—'}</span>
          <span className="pa-row"><Badge tone={tone}>{label}</Badge>{SRC[a.source] ? <Badge tone="info">{SRC[a.source]}</Badge> : null}</span>
        </div>
        <div className="pa-stack" style={{ marginTop: 12 }}>
          <CheckinPanel appt={a} />
          <Btn kind="ghost" icon="info" onClick={() => go('tt_appt', { id: a.id })}>Chi tiết lịch hẹn</Btn>
        </div>
      </Card>
    );
  }
  if (r.type === 'patient') {
    const p = r.patient;
    return (
      <Card data-result="patient">
        <div className="tt-who"><span className="pa-muted">Bệnh nhân {p.code}</span><span className="tt-name">{p.full_name}</span><span className="tt-sub">{ageGender(p.dob, p.gender)}</span></div>
        <div className="tt-actions" style={{ marginTop: 12 }}>
          <Btn icon="clipboard-list" onClick={() => go('tt_patient', { id: p.id, reg: 1 })}>Đăng ký khám</Btn>
          <Btn kind="secondary" icon="user" onClick={() => go('tt_patient', { id: p.id })}>Mở hồ sơ</Btn>
        </div>
      </Card>
    );
  }
  if (r.type === 'visit') {
    const v = r.visit;
    return (
      <Card data-result="visit">
        <div className="tt-who"><span className="pa-muted">Lượt khám {v.code}</span><span className="tt-name">{v.full_name}</span><span className="tt-sub">Số {v.display_no || '—'} · phòng {v.room}</span></div>
        <div className="tt-actions" style={{ marginTop: 12 }}><Btn kind="secondary" icon="user" onClick={() => go('tt_patient', { id: v.patient_id })}>Mở hồ sơ</Btn></div>
      </Card>
    );
  }
  if (r.type === 'cccd') {
    if (!r.ok) return <Card tone="bad" data-result="cccd">{(r.errors || ['Không đọc được CCCD']).map((e) => <p key={e} className="tt-err">{e}</p>)}<Btn kind="secondary" onClick={onReset}>Quét lại</Btn></Card>;
    const f = r.fields;
    return (
      <Card data-result="cccd">
        <div className="tt-who"><span className="pa-muted">CCCD</span><span className="tt-name">{f.full_name}</span><span className="tt-sub">{ageGender(f.dob, f.gender)}</span></div>
        {(r.warnings || []).map((w) => <p key={w} className="tt-warn">{w}</p>)}
        {r.existing ? (
          <div className="tt-actions" style={{ marginTop: 12 }}>
            <p className="pa-muted">Đã có hồ sơ: <b>{r.existing.full_name}</b> ({r.existing.code})</p>
            <Btn icon="clipboard-list" onClick={() => go('tt_patient', { id: r.existing.id, reg: 1 })}>Đăng ký khám</Btn>
            <Btn kind="secondary" icon="user" onClick={() => go('tt_patient', { id: r.existing.id })}>Mở hồ sơ</Btn>
          </div>
        ) : (
          <div className="tt-actions" style={{ marginTop: 12 }}>
            <Btn icon="user-plus" onClick={() => { setHandoff({ cccd: f }); go('tt_register', { src: 'cccd' }); }}>Đăng ký mới</Btn>
          </div>
        )}
      </Card>
    );
  }
  return <Card tone="bad"><p className="tt-err">Nội dung mã không nhận ra</p></Card>;
}

export default function TtCheckin() {
  const [result, setResult] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(0);

  const onScan = async (text) => {
    setBusy(true); setErr(''); setResult(null);
    try {
      const r = await raw('/api/reception/scan', 'POST', { text });
      if (!r.ok) setErr(r.data?.error || `Không đọc được mã (${r.status})`); else { setResult(r.data); setKey((k) => k + 1); }
    } catch (e) { setErr(e.message || 'Không đọc được mã'); } finally { setBusy(false); }
  };
  const reset = () => { setResult(null); setErr(''); };

  return (
    <Screen title="Check-in">
      <Section title="Quét hoặc gõ mã">
        <div className="tt-scan">
          <Scanner formats={['qr_code']} label="Quét QR lịch hẹn, mã bệnh nhân hoặc CCCD" placeholder="Hoặc gõ mã lịch hẹn / mã bệnh nhân" once autoStart={false} onResult={(t) => onScan(t)} />
          {busy ? <p className="pa-muted" role="status">Đang kiểm tra mã...</p> : null}
          {err ? <Card tone="bad"><p className="tt-err" role="alert">{err}</p><Btn kind="secondary" onClick={reset}>Thử lại</Btn></Card> : null}
          {result ? <div key={key}><Result r={result} onReset={reset} /></div> : null}
          {result ? <Btn kind="secondary" icon="refresh" onClick={reset}>Quét mã khác</Btn> : null}
        </div>
      </Section>
      <Section title="Tìm bệnh nhân">
        <PatientPicker onPick={(p) => go('tt_patient', { id: p.id })} />
        <div className="pa-list" style={{ marginTop: 10 }}><Item icon="user-plus" title="Đăng ký bệnh nhân mới" onClick={() => go('tt_register')} /></div>
      </Section>
    </Screen>
  );
}
