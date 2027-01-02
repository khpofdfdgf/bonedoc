// Đăng ký khám: tìm bệnh nhân -> chọn -> lấy số. Từ trang Bệnh nhân bấm "Đăng ký khám" sẽ vào thẳng bước lấy số.
// Phiếu có mã vạch Code128 (SVG tự tạo) và QR theo dõi số (SVG do máy chủ tạo).
import { useEffect, useRef, useState } from 'react';
import { api, raw } from '../lib/api.js';
import { formData } from '../lib/form.js';
import { useApi } from '../lib/hooks.js';
import { Button, Card, Empty, Field, FormGrid, Select, Table, Toolbar, confirmBox, toast } from '../ui/index.js';
import { Barcode } from './reception/common.jsx';
import KioskLinkPopup from './reception/KioskLinkPopup.jsx';

const PAYER = { self: 'Dịch vụ', bhyt: 'BHYT', private_insurance: 'Bảo hiểm tư nhân' };
const PRIORITY = { emergency: 'Cấp cứu', pregnant: 'Phụ nữ có thai', disabled: 'Người khuyết tật', veteran: 'Người có công', vip: 'VIP' };

export default function Register() {
  const docs = useApi('/api/reception/doctors');
  const rooms = useApi('/api/reception/rooms');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState(null);
  const [picked, setPicked] = useState(() => {   // chuyển từ trang Bệnh nhân
    try { return JSON.parse(sessionStorage.getItem('reception.pick') || 'null'); } catch { return null; }
  });
  const [out, setOut] = useState(null);
  const [saving, setSaving] = useState(false);
  const reasonRef = useRef(null);
  const qRef = useRef(null);
  useEffect(() => { sessionStorage.removeItem('reception.pick'); }, []);
  useEffect(() => { if (picked) reasonRef.current?.focus(); }, [picked]);

  const pick = (p) => { setPicked({ id: p.id, label: `${p.code} · ${p.full_name}` }); setOut(null); };
  const search = async (e) => {
    e?.preventDefault();
    try {
      const r = await api('/api/reception/patients?q=' + encodeURIComponent(q));
      setRows(r);
      if (r.length === 1) pick(r[0]);   // một kết quả: chọn luôn
    } catch { /* đã có toast */ }
  };

  const submit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const send = async (force) => {
      const body = formData(f);
      body.patient_id = picked.id;
      if (force) body.force = true;
      if (!body.doctor_id) delete body.doctor_id;
      if (!body.priority_reason) { delete body.priority_reason; delete body.priority_note; }
      body.origin = location.origin;   // địa chỉ trong QR trên phiếu
      const r = await raw('/api/reception/visits', 'POST', body);
      if (r.status === 409 && !force && await confirmBox(r.data.error + '\nVẫn đăng ký thêm?', { okText: 'Vẫn đăng ký' })) return send(true);
      if (!r.ok) { toast(r.data.error || 'Không đăng ký được', true); return null; }
      return r.data;
    };
    setSaving(true);
    try {
      const d = await send(false);
      if (d) { setOut(d); setPicked(null); }
    } catch { toast('Không đăng ký được', true); } finally { setSaving(false); }
  };

  const next = () => { setPicked(null); setOut(null); setRows(null); setQ(''); qRef.current?.focus(); };
  const roomList = rooms.data?.length ? rooms.data.map((r) => [r.code, r.code]) : [['P1', 'P1']];

  return (
    <div data-page="register">
      <form className="toolbar noprint" onSubmit={search}>
        <Field label="Tìm bệnh nhân (tên, SĐT đầy đủ, mã BN, CCCD)">
          <input ref={qRef} value={q} onChange={(e) => setQ(e.target.value)} size={32} autoFocus />
        </Field>
        <Button variant="pri" type="submit" icon="search">Tìm</Button>
      </form>

      {rows && !out && (
        <Card className="noprint">
          <Table rows={rows} empty={<Empty text="Không tìm thấy. Tạo hồ sơ ở trang Bệnh nhân." icon="users" />} columns={[
            { key: 'code', label: 'Mã' },
            { key: 'full_name', label: 'Họ tên' },
            { key: 'dob', label: 'Năm sinh' },
            { key: 'phone', label: 'SĐT' },
            { key: 'allergy', label: 'Dị ứng', render: (p) => <span className="warn">{p.allergy ? p.allergy : p.has_allergy ? 'Có dị ứng' : ''}</span> },
            { key: 'act', label: '', render: (p) => <Button icon="check" onClick={() => pick(p)}>Chọn</Button> },
          ]} />
        </Card>
      )}

      {picked && (
        <form className="card noprint" onSubmit={submit}>
          <h3>{picked.label}</h3>
          <FormGrid>
            <Field label="Hình thức"><Select name="payer" options={PAYER} /></Field>
            <Field label="Phòng"><Select name="room" options={roomList} /></Field>
            <Field label="Bác sĩ"><Select name="doctor_id" options={(docs.data || []).map((d) => [d.id, d.full_name])} placeholder="—" /></Field>
            <Field label="Lý do khám"><input name="reason" ref={reasonRef} /></Field>
            <Field label="Ưu tiên"><Select name="priority_reason" options={PRIORITY} placeholder="Không" /></Field>
            <Field label="Lý do ưu tiên"><input name="priority_note" /></Field>
          </FormGrid>
          <Toolbar><Button variant="pri" type="submit" icon="list-ordered" busy={saving}>Cấp số</Button></Toolbar>
        </form>
      )}

      {out && (
        <Card className="ticket">
          <h3>Số thứ tự: {out.display_no} · phòng {out.room}</h3>
          <p>Mã lượt khám: {out.code} · Phía trước: <b>{out.patients_ahead}</b> người</p>
          {(out.warnings || []).map((w, i) => <p key={i} className="warn">{w}</p>)}
          <Barcode text={out.code} />
          <div className="ticket-qr" style={{ display: 'flex', gap: 12, alignItems: 'center', maxWidth: '100%' }}>
            {/* QR do máy chủ tạo (SVG), không chứa dữ liệu người dùng nhập */}
            {out.qr_svg && <span dangerouslySetInnerHTML={{ __html: out.qr_svg }} />}
            <span className="muted">Quét QR để theo dõi số thứ tự trên điện thoại</span>
          </div>
          <Toolbar className="noprint">
            <Button variant="pri" icon="printer" onClick={() => window.print()}>In phiếu</Button>
            <Button variant="ghost" icon="user-plus" onClick={next}>Bệnh nhân tiếp theo</Button>
          </Toolbar>
        </Card>
      )}
      <KioskLinkPopup />
    </div>
  );
}
