// Tiếp tân: chi tiết một lịch hẹn: xác nhận lịch chờ, check-in (id_checked), hủy có lý do, đánh dấu vắng.
// API: GET /api/reception/appointments/:id, POST .../status {status}, POST .../cancel {reason_code, note}, POST .../checkin
// Lý do khám trong lịch là dữ liệu sức khỏe: không hiện trên màn hình này.
import { useState } from 'react';
import { go, raw, toast, useApi, dmy } from '../lib.js';
import { Badge, Btn, Card, Chips, Field, Load, Screen, Section, Sheet, Textarea, ask } from '../ui.js';
import CheckinPanel from '../tt/CheckinPanel.jsx';
import Ticket from '../tt/Ticket.jsx';
import { APPT_ST, CANCEL_REASONS, SRC, hhmm } from '../tt/util.js';
import '../tt/tt.css';

export const roles = ['receptionist'];
export const tab = 'tt_appts';

export default function TtAppt({ params }) {
  const id = Number(params.id);
  const st = useApi(id ? `/api/reception/appointments/${id}` : null);
  const [cancel, setCancel] = useState(false);
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [tk, setTk] = useState(null);

  const call = async (key, path, body, okMsg) => {
    setBusy(key); setErr('');
    try {
      const r = await raw(`/api/reception/appointments/${id}/${path}`, 'POST', body);
      if (!r.ok) { setErr(r.data?.error || `Không thực hiện được (${r.status})`); return false; }
      toast(okMsg); st.reload(); return true;
    } catch (e) { setErr(e.message || 'Không thực hiện được'); return false; } finally { setBusy(''); }
  };
  const confirm = () => call('confirm', 'status', { status: 'confirmed' }, 'Đã xác nhận lịch hẹn');
  const noShow = async () => { if (await ask('Đánh dấu bệnh nhân này vắng mặt?', { title: 'Vắng mặt', ok: 'Đánh dấu', danger: true })) call('ns', 'status', { status: 'no_show' }, 'Đã đánh dấu vắng mặt'); };
  const doCancel = async () => {
    if (!code) { setErr('Chọn lý do hủy'); return; }
    if (code === 'other' && !note.trim()) { setErr('Lý do "Khác" cần ghi chú'); return; }
    if (!(await ask('Hủy lịch hẹn này? Không hoàn tác được.', { title: 'Hủy lịch hẹn', ok: 'Hủy lịch', cancel: 'Giữ lịch', danger: true }))) return;
    if (await call('cancel', 'cancel', { reason_code: code, note: note.trim() || undefined }, 'Đã hủy lịch hẹn')) setCancel(false);
  };

  return (
    <Screen title="Lịch hẹn" back="tt_appts">
      {!id ? <p className="tt-err">Thiếu mã lịch hẹn</p> : (
        <Load s={st}>{(a) => {
          const [tone, label] = APPT_ST[a.status] || ['muted', a.status];
          const open = ['pending', 'confirmed'].includes(a.status);
          const past = open && String(a.start_at).replace('T', ' ') <= new Date().toLocaleString('sv-SE').slice(0, 16);
          return (
            <>
              <Card data-appt={a.id}>
                <div className="tt-who">
                  <span className="pa-muted">Mã hẹn {a.code}</span>
                  <span className="tt-name">{a.patient_name || a.guest_name || 'Khách đặt lịch'}</span>
                  <span className="tt-sub">{dmy(a.start_at)} lúc {hhmm(a.start_at)} · {a.doctor_name || '—'}</span>
                  <span className="pa-row"><Badge tone={tone}>{label}</Badge>{SRC[a.source] ? <Badge tone="info">{SRC[a.source]}</Badge> : null}</span>
                </div>
                <dl className="pa-kv" style={{ marginTop: 10 }}>
                  {a.patient_code ? <><dt>Mã BN</dt><dd>{a.patient_code}</dd></> : <><dt>Hồ sơ</dt><dd>Chưa gắn hồ sơ</dd></>}
                  {a.guest_phone ? <><dt>SĐT</dt><dd>{a.guest_phone}</dd></> : null}
                  {a.room ? <><dt>Phòng</dt><dd>{a.room}</dd></> : null}
                </dl>
              </Card>
              {err ? <p className="tt-err" role="alert">{err}</p> : null}
              {a.status === 'pending' ? (
                <Card tone="warn"><p>Lịch này đang chờ phòng khám xác nhận.</p><Btn block icon="check" busy={busy === 'confirm'} onClick={confirm}>Xác nhận lịch hẹn</Btn></Card>
              ) : null}
              {tk ? <Section title="Check-in"><Ticket r={tk} /></Section>
                : open ? <Section title="Check-in"><CheckinPanel appt={a} patientId={params.pid} onDone={(r) => { setTk(r); st.reload(); }} /></Section> : null}
              {a.patient_id ? <div className="tt-actions"><Btn kind="secondary" icon="user" onClick={() => go('tt_patient', { id: a.patient_id })}>Mở hồ sơ bệnh nhân</Btn></div> : null}
              {open ? (
                <div className="tt-actions" style={{ marginTop: 12 }}>
                  {past ? <Btn kind="secondary" icon="user-check" busy={busy === 'ns'} onClick={noShow}>Đánh dấu vắng mặt</Btn> : null}
                  <Btn kind="danger" icon="x" onClick={() => { setCancel(true); setErr(''); }}>Hủy lịch hẹn</Btn>
                  <Btn kind="ghost" icon="panel-left" onClick={() => { location.href = '/quan-ly#appointments'; }}>Đổi giờ ở bản đầy đủ</Btn>
                </div>
              ) : null}
              <Sheet open={cancel} onClose={() => setCancel(false)} title="Hủy lịch hẹn"
                footer={<><Btn kind="secondary" onClick={() => setCancel(false)}>Đóng</Btn><Btn kind="danger" busy={busy === 'cancel'} onClick={doCancel}>Hủy lịch</Btn></>}>
                <div className="pa-stack">
                  <Field label="Lý do hủy *"><Chips options={CANCEL_REASONS.map(([value, label2]) => ({ value, label: label2 }))} value={code} onChange={setCode} label="Lý do hủy" /></Field>
                  <Field label={code === 'other' ? 'Ghi chú *' : 'Ghi chú'}><Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} aria-label="Ghi chú" /></Field>
                  {err ? <p className="tt-err" role="alert">{err}</p> : null}
                </div>
              </Sheet>
            </>
          );
        }}</Load>
      )}
    </Screen>
  );
}
