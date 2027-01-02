// Lịch hẹn: xem theo ngày/bác sĩ, đặt, đổi giờ, huỷ có lý do, check-in (bằng QR / mã hẹn), vắng mặt.
import { useState } from 'react';
import { api, raw } from '../lib/api.js';
import { formData } from '../lib/form.js';
import { qs, today } from '../lib/format.js';
import { useAction, useApi } from '../lib/hooks.js';
import { useSession } from '../lib/session.js';
import { Button, Card, Empty, Field, FormGrid, Modal, Select, Table, Tag, Toolbar, confirmBox, promptBox, toast } from '../ui/index.js';
import QrScan from './reception/QrScan.jsx';
import { ServerSvg, canWriteReception } from './reception/common.jsx';
import KioskLinkPopup from './reception/KioskLinkPopup.jsx';

const ST = { pending: 'Chờ xác nhận', confirmed: 'Đã xác nhận', arrived: 'Đã đến', in_progress: 'Đang khám', done: 'Hoàn tất', cancelled: 'Đã huỷ', no_show: 'Vắng mặt' };
const SRC = { app: 'App', zalo: 'Zalo' };   // nguồn đặt lịch của app bệnh nhân (nhóm DK)
const CANCEL = { patient_busy: 'Bệnh nhân bận', doctor_off: 'Bác sĩ nghỉ', other: 'Khác' };

export default function Appointments() {
  const { hasRole } = useSession();
  const canWrite = canWriteReception(hasRole);
  const docs = useApi('/api/reception/doctors');   // chỉ bác sĩ thuộc khu vực trong phạm vi
  const [filter, setFilter] = useState({ date: today(), doctor_id: '' });
  const list = useApi('/api/reception/appointments' + qs(filter));
  const [scanOut, setScanOut] = useState(null);
  const [qr, setQr] = useState(null);
  const [cancelFor, setCancelFor] = useState(null);
  const doctors = (docs.data || []).map((d) => [d.id, d.full_name]);

  // TD-11: quét QR lịch hẹn (hoặc nhập mã hẹn) -> tạo lượt khám, báo đến sớm/muộn
  const checkinByText = async (text, extra = {}) => {
    const r = await raw('/api/reception/checkin', 'POST', { text, origin: location.origin, ...extra });
    if (r.status === 400 && /patient_id/.test(r.data.error || '') && !extra.patient_id) {
      const pid = Number(await promptBox('Lịch đặt online chưa có hồ sơ: nhập ID hồ sơ bệnh nhân để gắn:', { type: 'number', required: true }));
      if (pid) return checkinByText(text, { patient_id: pid });
      return undefined;
    }
    if (!r.ok) { setScanOut({ error: r.data.error || 'Không check-in được' }); return undefined; }
    setScanOut(r.data);
    toast('Đã check-in, số ' + r.data.display_no);
    if (r.data.app_link) toast(r.data.app_link.message || (r.data.app_link.linked ? 'Đã liên kết hồ sơ với tài khoản app' : 'Chưa liên kết tài khoản app'), !r.data.app_link.linked);
    list.reload();
    return r.data;
  };

  const [act, busy] = useAction(async (a, x) => {
    if (a === 'qr') { setQr(await api(`/api/reception/appointments/${x.id}/qr`)); return null; }
    if (a === 'ci') {
      const body = {};
      if (!x.patient_id) {
        const pid = Number(await promptBox('Lịch online: nhập ID hồ sơ bệnh nhân để gắn', { type: 'number', required: true }));
        if (!pid) return null;
        body.patient_id = pid;
      }
      if (x.source === 'app') body.id_checked = await confirmBox('Đã đối chiếu giấy tờ tùy thân (CCCD/hộ chiếu) của người đến khám với thông tin đặt trên app?');
      const r = await api(`/api/reception/appointments/${x.id}/checkin`, 'POST', body);
      toast('Số: ' + r.display_no);
      if (r.app_link) toast(r.app_link.message || (r.app_link.linked ? 'Đã liên kết hồ sơ với tài khoản app' : 'Chưa liên kết tài khoản app'), !r.app_link.linked);
    } else if (a === 'mv') {
      const s = await promptBox('Giờ mới (YYYY-MM-DDTHH:mm):', { type: 'datetime-local', required: true, value: String(x.start_at).slice(0, 16) });
      if (!s) return null;
      const reason = await promptBox('Lý do đổi giờ:');
      if (reason == null) return null;
      await api(`/api/reception/appointments/${x.id}/reschedule`, 'PUT', { start_at: s, reason });
    } else if (a === 'ns') {
      await api(`/api/reception/appointments/${x.id}/status`, 'POST', { status: 'no_show' });
    }
    list.reload();
    return true;
  });

  const columns = [
    { key: 'time', label: 'Giờ', render: (a) => String(a.start_at).slice(11) },
    { key: 'patient_name', label: 'Bệnh nhân', render: (a) => <>{a.patient_name} {a.source === 'online' && <Tag>online</Tag>} {SRC[a.source] && <Tag tone="info">{SRC[a.source]}</Tag>}</> },
    { key: 'doctor_name', label: 'Bác sĩ' },
    { key: 'status', label: 'Trạng thái', render: (a) => <Tag tone={a.status === 'cancelled' || a.status === 'no_show' ? 'bad' : 'ok'}>{ST[a.status] || a.status}</Tag> },
    { key: 'code', label: 'Mã hẹn' },
    { key: 'act', label: '', render: (a) => (canWrite && ['pending', 'confirmed'].includes(a.status) ? (
      <span className="inline">
        <Button icon="calendar-check" disabled={busy} onClick={() => act('ci', a)}>Check-in</Button>
        <Button iconOnly icon="qr" title="Mã QR lịch hẹn" onClick={() => act('qr', a)} />
        <Button iconOnly icon="clock" title="Đổi giờ" onClick={() => act('mv', a)} />
        <Button iconOnly icon="user-check" title="Vắng mặt" onClick={() => act('ns', a)} />
        <Button iconOnly variant="danger" icon="x" title="Huỷ lịch" onClick={() => setCancelFor(a)} />
      </span>
    ) : null) },
  ];

  return (
    <div data-page="appointments">
      <form className="toolbar noprint" onSubmit={(e) => { e.preventDefault(); const f = formData(e.currentTarget); setFilter({ date: f.date, doctor_id: f.doctor_id }); list.reload(); }}>
        <Field label="Ngày"><input type="date" name="date" defaultValue={filter.date} /></Field>
        <Field label="Bác sĩ"><Select name="doctor_id" options={doctors} placeholder="Tất cả" defaultValue={filter.doctor_id} /></Field>
        <Button type="submit" icon="refresh">Xem</Button>
      </form>

      {canWrite && (
        <Card title="Check-in bằng QR" icon="qr" className="noprint">
          <QrScan label="Mã hẹn / QR" placeholder="Quét QR hoặc nhập mã hẹn (8 ký tự) rồi Enter" onText={(t) => checkinByText(t)} />
          <div role="status">
            {scanOut?.error && <p className="warn">{scanOut.error}</p>}
            {scanOut && !scanOut.error && (
              <>
                <p><b>Số {scanOut.display_no}</b> · phòng {scanOut.room} · phía trước {scanOut.patients_ahead} người</p>
                {scanOut.timing_warning && <p className="warn">{scanOut.timing_warning}: xử lý (đổi giờ hoặc nhận như khách vãng lai) nếu cần.</p>}
              </>
            )}
          </div>
        </Card>
      )}

      {qr && (
        <Card className="qrbox">
          <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
            <ServerSvg svg={qr.svg} size={140} />
            <div>
              <h3>Mã hẹn {qr.code}</h3>
              <p className="muted">Bệnh nhân đưa mã này khi đến để check-in.</p>
              <Toolbar className="noprint">
                <Button variant="ghost" icon="printer" onClick={() => window.print()}>In</Button>
                <Button variant="ghost" icon="x" onClick={() => setQr(null)}>Đóng</Button>
              </Toolbar>
            </div>
          </div>
        </Card>
      )}

      {canWrite && <NewAppointment doctors={doctors} onDone={list.reload} />}

      <Card className="noprint">
        {list.error && list.data === undefined
          ? <p className="warn" role="alert">{list.error.message}</p>
          : <Table rows={list.data || []} columns={columns} empty={<Empty text="Không có lịch hẹn trong ngày này" icon="calendar" />} />}
      </Card>

      <CancelModal appt={cancelFor} onClose={() => setCancelFor(null)} onDone={() => { setCancelFor(null); list.reload(); }} />
      <KioskLinkPopup onLinked={list.reload} />
    </div>
  );
}

function NewAppointment({ doctors, onDone }) {
  const [patients, setPatients] = useState([]);
  const [create, saving] = useAction(async (b) => api('/api/reception/appointments', 'POST', b), { ok: (r) => 'Đã đặt, mã ' + r.code, after: onDone });
  const find = async (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    try {
      const rows = await api('/api/reception/patients?q=' + encodeURIComponent(e.target.value));
      setPatients(rows);
      if (!rows.length) toast('Không tìm thấy bệnh nhân', true);
    } catch { /* đã có toast */ }
  };
  return (
    <form className="card noprint" onSubmit={(e) => { e.preventDefault(); const b = formData(e.currentTarget); b.start_at = b.start_at.slice(0, 16); create(b); }}>
      <h3>Đặt lịch</h3>
      <FormGrid>
        <Field label="Tìm bệnh nhân (mã BN / tên / SĐT đầy đủ)"><input onKeyDown={find} placeholder="Nhập rồi Enter" /></Field>
        <Field label="Bệnh nhân">
          <Select name="patient_id" required options={patients.map((p) => [p.id, `${p.code} ${p.full_name}`])} />
        </Field>
        <Field label="Bác sĩ"><Select name="doctor_id" options={doctors} /></Field>
        <Field label="Giờ"><input type="datetime-local" name="start_at" required /></Field>
        <Field label="Lý do"><input name="reason" /></Field>
        <div style={{ alignSelf: 'end' }}><Button variant="pri" type="submit" icon="calendar-plus" busy={saving}>Đặt lịch</Button></div>
      </FormGrid>
    </form>
  );
}

function CancelModal({ appt, onClose, onDone }) {
  const [code, setCode] = useState('patient_busy');
  const [note, setNote] = useState('');
  const [cancel, busy] = useAction(async () => api(`/api/reception/appointments/${appt.id}/cancel`, 'POST', { reason_code: code, note: code === 'other' ? note : '' }), { ok: 'Đã huỷ lịch', after: onDone });
  return (
    <Modal open={!!appt} title="Huỷ lịch hẹn" icon="x" onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Không huỷ</Button><Button variant="danger" busy={busy} onClick={() => cancel()}>Huỷ lịch</Button></>}>
      {appt && <p>{appt.patient_name} · {String(appt.start_at).replace('T', ' ').slice(0, 16)} · {appt.code}</p>}
      <Field label="Lý do huỷ"><Select value={code} onChange={(e) => setCode(e.target.value)} options={CANCEL} /></Field>
      {code === 'other' && <Field label="Ghi chú"><input value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
    </Modal>
  );
}
