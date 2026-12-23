// Tiếp tân: thông tin cơ bản của bệnh nhân (KHÔNG có dữ liệu lâm sàng), đăng ký khám, liên kết app bệnh nhân.
// API: GET /api/reception/patients/:id (máy chủ đã bỏ dị ứng/tiền sử với tiếp tân), POST /api/reception/visits, /api/pa-link/*
import { useState } from 'react';
import { ageGender, dmy, useApi } from '../lib.js';
import { Badge, Btn, Card, Icon, Item, Load, Screen, Section } from '../ui.js';
import AppLink from '../tt/AppLink.jsx';
import VisitSheet from '../tt/VisitSheet.jsx';
import '../tt/tt.css';

export const roles = ['receptionist'];
export const tab = 'tt_checkin';

const VST = { waiting: 'Đang chờ', examining: 'Đang khám', done: 'Hoàn tất', cancelled: 'Đã hủy' };
const ALERT_TONE = { bad: 'bad', warn: 'warn', info: 'info' };

export default function TtPatient({ params }) {
  const id = Number(params.id);
  const st = useApi(id ? `/api/reception/patients/${id}` : null);
  const [reg, setReg] = useState(params.reg === '1');
  const [done, setDone] = useState(false);

  return (
    <Screen title="Bệnh nhân" back="tt_checkin">
      {!id ? <p className="tt-err">Thiếu mã bệnh nhân</p> : (
        <Load s={st}>{(d) => {
          if (d.merged_into) return <Card tone="warn"><p>Hồ sơ này đã gộp vào hồ sơ chính.</p><Btn onClick={() => { location.hash = '#tt_patient?id=' + d.merged_into; }}>Mở hồ sơ chính</Btn></Card>;
          const p = d.patient;
          const today = new Date().toLocaleDateString('sv-SE');
          const todays = (d.visits || []).filter((v) => String(v.registered_at || '').slice(0, 10) === today);
          return (
            <>
              <Card data-patient={p.id}>
                <div className="tt-who">
                  <span className="pa-muted">{p.code}</span>
                  <span className="tt-name">{p.full_name}</span>
                  <span className="tt-sub">{ageGender(p.dob, p.gender)}{p.dob ? ` · sinh ${p.dob.length > 4 ? dmy(p.dob) : p.dob}` : ''}</span>
                </div>
                <dl className="pa-kv" style={{ marginTop: 10 }}>
                  <dt>SĐT</dt><dd>{p.phone || '—'}</dd>
                  <dt>CCCD</dt><dd>{p.national_id_masked || '—'}</dd>
                  <dt>Địa chỉ</dt><dd>{p.address || '—'}</dd>
                </dl>
              </Card>
              {(d.alerts || []).length ? (
                <div className="pa-stack">
                  {d.alerts.map((a, i) => <Card key={i} tone={ALERT_TONE[a.level] === 'info' ? undefined : ALERT_TONE[a.level]}><span className="pa-row"><Icon name="alert-triangle" size={18} /> {a.text}</span></Card>)}
                </div>
              ) : null}
              <div className="tt-actions">
                <Btn icon="clipboard-list" onClick={() => { setDone(false); setReg(true); }}>Đăng ký khám</Btn>
              </div>
              {todays.length ? (
                <Section title="Hôm nay">
                  <div className="pa-list">
                    {todays.map((v) => <Item key={v.id} icon="queue" title={`${v.code}`} sub={`Phòng ${v.room}`} right={<Badge tone={v.status === 'waiting' ? 'info' : 'muted'}>{VST[v.status] || v.status}</Badge>} />)}
                  </div>
                </Section>
              ) : null}
              <AppLink patientId={p.id} />
              <div className="pa-list" style={{ marginTop: 12 }}>
                <Item icon="panel-left" title="Mở bản đầy đủ" sub="Sửa hồ sơ, BHYT, đồng ý dữ liệu" href="/quan-ly#patients" />
              </div>
              <VisitSheet open={reg} patient={p} onClose={() => { setReg(false); if (done) st.reload(); }} onDone={() => setDone(true)} />
            </>
          );
        }}</Load>
      )}
    </Screen>
  );
}
