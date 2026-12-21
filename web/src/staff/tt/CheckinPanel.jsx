// Check-in một lịch hẹn: ô "Đã đối chiếu CCCD/giấy tờ" (gửi id_checked), nút Check-in, rồi hiện số thứ tự.
// Lịch đặt online chưa có hồ sơ: chọn hồ sơ có sẵn hoặc đăng ký mới (patient_id gửi kèm).
// Check-in cấp số cần có mạng: KHÔNG xếp hàng gửi sau (hộp thư đi không dùng ở đây).
import { useState } from 'react';
import { api, go, today, useAction } from '../lib.js';
import { Btn, Check } from '../ui.js';
import PatientPicker from './PatientPicker.jsx';
import Ticket from './Ticket.jsx';
import './tt.css';

export default function CheckinPanel({ appt, patientId, onDone }) {
  const [checked, setChecked] = useState(false);
  const [pid, setPid] = useState(patientId ? Number(patientId) : null);
  const [picked, setPicked] = useState(null);
  const [res, setRes] = useState(null);
  const [err, setErr] = useState('');
  const needPatient = !appt.patient_id && !pid;
  const [run, busy] = useAction(async () => {
    setErr('');
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { setErr('Cần có mạng để check-in và cấp số.'); return; }
    const body = { id_checked: checked, origin: location.origin };
    if (!appt.patient_id && pid) body.patient_id = pid;
    try {
      const r = await api(`/api/reception/appointments/${appt.id}/checkin`, 'POST', body, { quiet: true });
      setRes(r);
      onDone?.(r);
    } catch (e) { setErr(e.message || 'Không check-in được'); }
  });

  if (res) return <Ticket r={res} />;
  if (appt.start_at && String(appt.start_at).slice(0, 10) !== today()) return <p className="tt-warn">Chỉ check-in được trong đúng ngày hẹn ({String(appt.start_at).slice(0, 10).split('-').reverse().join('/')}).</p>;
  if (!['pending', 'confirmed'].includes(appt.status)) return null;
  return (
    <div className="pa-stack" data-checkin>
      {needPatient ? (
        <div className="pa-stack">
          <p className="tt-warn">Lịch đặt online chưa có hồ sơ. Chọn hồ sơ bệnh nhân hoặc đăng ký mới.</p>
          {picked ? null : <PatientPicker onPick={(p) => { setPicked(p); setPid(p.id); }} />}
          <Btn kind="secondary" icon="user-plus" onClick={() => go('tt_register', { appt: appt.id })}>Đăng ký hồ sơ mới</Btn>
        </div>
      ) : null}
      {picked ? <p className="pa-muted">Gắn với hồ sơ: <b>{picked.full_name}</b> ({picked.code})</p> : null}
      <div className="tt-check">
        <Check checked={checked} onChange={setChecked}>Đã đối chiếu CCCD/giấy tờ tùy thân của người đến khám</Check>
      </div>
      {err ? <p className="tt-err" role="alert">{err}</p> : null}
      <Btn block icon="calendar-check" busy={busy} disabled={needPatient} onClick={() => run()}>Check-in</Btn>
    </div>
  );
}
