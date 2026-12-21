// Đăng ký khám cho bệnh nhân đã có hồ sơ: POST /api/reception/visits -> số thứ tự. Cần có mạng (không xếp hàng gửi sau).
import { useState } from 'react';
import { raw, useApi, toast } from '../lib.js';
import { Btn, Chips, Field, Input, Select, Sheet, Spinner, ask } from '../ui.js';
import Ticket from './Ticket.jsx';
import { PAYERS } from './util.js';
import './tt.css';

export default function VisitSheet({ open, onClose, patient, onDone }) {
  const rooms = useApi(open ? '/api/reception/rooms' : null);
  const docs = useApi(open ? '/api/reception/doctors' : null);
  const [room, setRoom] = useState('');
  const [doctor, setDoctor] = useState('');
  const [payer, setPayer] = useState('self');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [res, setRes] = useState(null);

  const submit = async (force) => {
    setErr('');
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { setErr('Cần có mạng để đăng ký khám và cấp số.'); return; }
    setBusy(true);
    try {
      const body = { patient_id: patient.id, payer, origin: location.origin };
      if (room) body.room = room;
      if (doctor) body.doctor_id = Number(doctor);
      if (reason.trim()) body.reason = reason.trim();
      if (force) body.force = true;
      const r = await raw('/api/reception/visits', 'POST', body);
      if (r.status === 409 && /đã đăng ký khám hôm nay/.test(r.data?.error || '')) {
        setBusy(false);
        if (await ask(r.data.error.replace(/ Gửi force=true.*$/, '') + ' Vẫn đăng ký thêm?', { title: 'Đã có lượt hôm nay', ok: 'Đăng ký thêm', cancel: 'Không' })) return submit(true);
        return undefined;
      }
      if (!r.ok) { setErr(r.data?.error || `Không đăng ký được (${r.status})`); return undefined; }
      setRes(r.data);
      toast('Đã đăng ký, số ' + r.data.display_no);
      onDone?.(r.data);
    } catch (e) { setErr(e.message || 'Không đăng ký được'); } finally { setBusy(false); }
    return undefined;
  };
  const close = () => { setRes(null); setErr(''); onClose(); };
  const loading = open && (rooms.data === undefined || docs.data === undefined) && !(rooms.error || docs.error);

  return (
    <Sheet open={open} onClose={close} title={res ? 'Đã đăng ký khám' : 'Đăng ký khám'}
      footer={res ? <Btn onClick={close}>Xong</Btn> : <><Btn kind="secondary" onClick={close}>Đóng</Btn><Btn busy={busy} icon="check" onClick={() => submit(false)}>Đăng ký</Btn></>}>
      {res ? <Ticket r={res} /> : loading ? <Spinner /> : (
        <div className="pa-stack" data-visit-form>
          <p className="pa-muted"><b>{patient.full_name}</b> · {patient.code}</p>
          <Field label="Phòng khám"><Select value={room} onChange={(e) => setRoom(e.target.value)} placeholder="Tự chọn theo bác sĩ"
            options={(rooms.data || []).filter((x) => x.active !== 0).map((x) => [x.code, x.name && x.name !== x.code ? `${x.code} · ${x.name}` : x.code])} /></Field>
          <Field label="Bác sĩ"><Select value={doctor} onChange={(e) => setDoctor(e.target.value)} placeholder="Không chọn" options={(docs.data || []).map((d) => [d.id, d.full_name])} /></Field>
          <Field label="Hình thức khám"><Chips options={PAYERS.map(([value, label]) => ({ value, label }))} value={payer} onChange={setPayer} label="Hình thức khám" /></Field>
          <Field label="Lý do đến (không bắt buộc)"><Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></Field>
          {err ? <p className="tt-err" role="alert">{err}</p> : null}
        </div>
      )}
    </Sheet>
  );
}
