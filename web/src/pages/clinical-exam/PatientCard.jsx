// Đầu phiếu khám: thông tin bệnh nhân, cảnh báo dị ứng nổi bật, cảnh báo xét nghiệm nguy kịch, ghi nhận dị ứng mới,
// và thông báo nội dung sao chép chưa rà soát.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useApi } from '../../lib/hooks.js';
import { Button, Card, Icon, Tag, toast } from '../../ui/index.js';
import { A, GENDER, ageText } from './common.js';
import s from './exam.module.css';

function LabAlerts({ patientCode }) {
  // Vai trò không có quyền xem cảnh báo thì bỏ qua êm (quiet)
  const st = useApi(`${A}/lab/alerts?open=1`);
  const mine = (st.data || []).filter((a) => String(a.message).includes(patientCode));
  const ack = async (id) => { await api(`${A}/lab/alerts/${id}/ack`, 'POST', {}); st.reload(); };
  return mine.map((a) => (
    <p key={a.id} style={{ margin: '6px 0', color: 'var(--bad)', fontWeight: 600 }}>
      <Icon name="alert-triangle" /> {a.message} <Button variant="ghost" onClick={() => ack(a.id)}>Đã xem</Button>
    </p>
  ));
}

export default function PatientCard({ d, patient, lock, onAllergy, onHistory, onReviewed }) {
  const e = d.encounter, p = patient;
  const [na, setNa] = useState('');
  const allergy = [p.allergy, e.extra_allergy].filter(Boolean).join('; ');
  const cp = e.copied_from;

  const addAllergy = async () => {
    const t = na.trim();
    if (!t) return;
    try {
      const r = await api(`${A}/encounters/${e.id}/allergy`, 'POST', { text: t });
      onAllergy(r.allergy);
      setNa('');
      toast('Đã ghi dị ứng vào hồ sơ');
    } catch { /* api đã hiện toast */ }
  };
  const reviewed = async () => {
    try {
      await api(`${A}/encounters/${e.id}/structured`, 'PUT', { reviewed_copy: true });
      toast('Đã xác nhận rà soát');
      onReviewed();
    } catch { /* api đã hiện toast */ }
  };

  return (
    <>
      <div className="card" style={{ borderLeft: `4px solid ${allergy ? 'var(--bad)' : 'var(--ok)'}` }}>
        <div className="toolbar">
          <h3 className="inline" style={{ margin: 0, flexWrap: 'wrap' }}>
            <Icon name="user" /> {p.full_name}{' '}
            <span className="muted">{p.code} · {p.dob} ({ageText(p.age_months)}) · {GENDER[p.gender] || ''}</span>
            {lock ? <Tag tone="ok">{e.status === 'signed' ? 'Đã ký' : 'Đã hoàn tất'}</Tag> : <Tag tone="warn">Đang khám</Tag>}
          </h3>
          <span className="grow" />
          <a href={`${A}/encounters/${e.id}/print`} target="_blank" rel="noopener"><Icon name="printer" /> In bệnh án</a>
          <Button variant="ghost" icon="clock" onClick={onHistory}>Lịch sử chỉnh sửa</Button>
        </div>
        {allergy
          ? <p style={{ margin: '6px 0', color: 'var(--bad)', fontWeight: 700, fontSize: 15 }}><Icon name="alert-triangle" /> DỊ ỨNG: {allergy}</p>
          : <p className="muted" style={{ margin: '6px 0' }}>Chưa ghi nhận dị ứng.</p>}
        {p.medical_history ? <p className="muted" style={{ margin: '0 0 6px' }}>Tiền sử: {p.medical_history}</p> : null}
        {p.insurance_no ? <p className="muted" style={{ margin: '0 0 6px' }}>BHYT: {p.insurance_no} ({p.insurance_from || ''} → {p.insurance_to || ''})</p> : null}
        {!lock && (
          <div className="toolbar" style={{ margin: '6px 0 0' }}>
            <input value={na} onChange={(ev) => setNa(ev.target.value)} placeholder="Ghi nhận dị ứng mới (tên thuốc/chất)" style={{ minWidth: 240 }} aria-label="Dị ứng mới" />
            <Button icon="plus" onClick={addAllergy}>Ghi vào hồ sơ</Button>
          </div>
        )}
        <LabAlerts patientCode={p.code} />
      </div>
      {cp && !cp.reviewed && (
        <Card className={s.noteBox}>
          <b><Icon name="alert-triangle" /> Nội dung sao chép từ lượt khám trước ({cp.fields.join(', ')}) chưa được rà soát.</b>{' '}
          <Button variant="pri" icon="check" onClick={reviewed}>Tôi đã rà soát</Button>
        </Card>
      )}
    </>
  );
}
