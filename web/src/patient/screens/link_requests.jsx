// Yêu cầu liên kết do nhân viên phòng khám gửi (cách B): bệnh nhân đối chiếu rồi bấm Đồng ý hoặc Không phải tôi.
import { useState } from 'react';
import { papi, toast, useInterval, usePapi } from '../lib.js';
import { Badge, Btn, Empty, Field, Load, Screen, Select, ask } from '../ui.jsx';
import { dtLocal } from '../lk/util.js';
import '../lk/lk.css';

export const tab = 'account';

function Req({ r, me, onDone }) {
  const [pid, setPid] = useState(r.profile_id || '');
  const [busy, setBusy] = useState('');
  const profiles = me.profiles || [];
  const mism = pid ? r.dob_mismatch?.[pid] : false;
  const approve = async (confirm_mismatch) => {
    setBusy('ok');
    try {
      await papi(`/link-requests/${r.id}/approve`, 'POST', { profile_id: pid || undefined, confirm_mismatch }, { quiet: true });
      await onDone('Đã liên kết hồ sơ với ' + r.tenant_name);
    } catch (x) {
      if (x.data?.need_confirm_mismatch && await ask(x.message, { ok: 'Đúng, vẫn liên kết', cancel: 'Quay lại', title: 'Ngày sinh khác nhau' })) { setBusy(''); return approve(true); }
      if (!x.data?.need_confirm_mismatch) { toast(x.message, true); if (x.status === 410 || x.status === 409) await onDone(); }
    } finally { setBusy(''); }
  };
  const reject = async () => {
    if (!(await ask(`Từ chối yêu cầu của ${r.tenant_name}? Hồ sơ sẽ không được liên kết.`, { ok: 'Không phải tôi', cancel: 'Quay lại', danger: true, title: 'Từ chối' }))) return;
    setBusy('no');
    try { await papi(`/link-requests/${r.id}/reject`, 'POST', {}); await onDone('Đã từ chối yêu cầu'); } catch { /* đã có thông báo lỗi */ } finally { setBusy(''); }
  };
  return (
    <div className="pa-card lk-req" data-request={r.id}>
      <h3>{r.tenant_name}</h3>
      <p className="pa-muted">Nhân viên {r.staff_name || 'phòng khám'} muốn liên kết hồ sơ khám <b>{r.patient_hint}</b>{r.patient_code ? ` (mã ${r.patient_code})` : ''} với tài khoản của bạn.</p>
      <div className="pa-row">
        <Badge tone={r.id_checked ? 'ok' : 'muted'}>{r.id_checked ? 'Đã đối chiếu giấy tờ tại quầy' : 'Chưa đối chiếu giấy tờ'}</Badge>
        <Badge tone="info">Hết hạn {dtLocal(r.expires_at).slice(11)}</Badge>
      </div>
      {r.kind === 'phone' && (
        <Field label="Đây là hồ sơ khám của ai?">
          <Select value={pid} onChange={(e) => setPid(Number(e.target.value) || '')} placeholder="Chọn người" options={profiles.map((p) => [p.id, `${p.full_name} (${p.relation_label})`])} />
        </Field>
      )}
      {mism ? <p className="lk-hint warn" role="alert">Ngày sinh của hồ sơ bạn chọn khác với hồ sơ ở phòng khám. Chỉ đồng ý nếu chắc chắn đúng người.</p> : null}
      <p className="lk-hint">Chỉ đồng ý khi bạn vừa làm việc với nhân viên này và đúng là hồ sơ của mình. Sau khi liên kết, phòng khám này sẽ hiện lịch khám, đơn thuốc, kết quả của hồ sơ đó trong app.</p>
      <div className="pa-grid2">
        <Btn kind="secondary" busy={busy === 'no'} disabled={!!busy} onClick={reject}>Không phải tôi</Btn>
        <Btn busy={busy === 'ok'} disabled={!!busy || (r.kind === 'phone' && !pid)} onClick={() => approve(false)}>Đồng ý</Btn>
      </div>
    </div>
  );
}

export default function LinkRequests({ me, reloadMe }) {
  const st = usePapi('/link-requests');
  const [msg, setMsg] = useState('');
  useInterval(() => { st.reload(); }, 10000);
  const done = async (m) => { if (m) setMsg(m); await reloadMe(); st.reload(); };
  return (
    <Screen title="Yêu cầu liên kết" back="account">
      {msg ? <p className="lk-hint" role="status">{msg}</p> : null}
      <Load s={st} empty={(d) => !d.length} emptyView={<Empty icon="inbox" title="Không có yêu cầu nào" text='Khi nhân viên phòng khám gửi yêu cầu (sau khi bạn đưa "Mã của tôi"), yêu cầu hiện ở đây.' action={<Btn kind="secondary" onClick={() => { location.hash = '#my_code'; }}>Mở Mã của tôi</Btn>} />}>
        {(rows) => <div className="pa-stack">{rows.map((r) => <Req key={r.id} r={r} me={me} onDone={done} />)}</div>}
      </Load>
    </Screen>
  );
}
