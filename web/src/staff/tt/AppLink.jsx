// Liên kết hồ sơ với tài khoản app bệnh nhân (cách B): quét QR "Mã của tôi" (PALINK:<mã>) hoặc theo SĐT trong hồ sơ.
// API: /api/pa-link/patients/:id (trạng thái), /request (gửi yêu cầu). Ẩn hẳn khi chế độ một phòng khám hoặc không đủ quyền.
import { useState } from 'react';
import Scanner from '../../ui/scan/Scanner.jsx';
import { api, dmy, useApi, useInterval } from '../lib.js';
import { Badge, Btn, Check, Field, Input, Item, Section, Sheet } from '../ui.js';
import './tt.css';

const METHOD = { claim: 'bệnh nhân tự nhận', staff: 'nhân viên đồng bộ', booking: 'từ lịch đặt trên app' };
export const palinkCode = (t) => String(t || '').trim().replace(/^PALINK:/i, '').trim().toUpperCase();

export default function AppLink({ patientId }) {
  const st = useApi(`/api/pa-link/patients/${patientId}`);
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [idChecked, setIdChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const [err, setErr] = useState('');
  const d = st.data;
  useInterval(() => { if (d?.pending?.length && document.visibilityState === 'visible') st.reload(); }, 8000);
  if (st.error || !d || d.platform === false) return null;

  const send = async (byPhone) => {
    setBusy(true); setErr(''); setRes(null);
    try {
      const body = byPhone ? { id_checked: idChecked } : { code: palinkCode(code), id_checked: idChecked };
      const r = await api(`/api/pa-link/patients/${patientId}/request`, 'POST', body, { quiet: true });
      setRes(r);
      if (r.status === 'pending') setCode('');
      st.reload();
    } catch (e) { setErr(e.message || 'Không gửi được yêu cầu'); } finally { setBusy(false); }
  };

  return (
    <Section title="Liên kết app bệnh nhân">
      <div className="pa-list" data-applink={d.linked ? 'linked' : 'none'}>
        <Item icon="link" title={d.linked ? 'Đã liên kết với tài khoản app' : 'Chưa liên kết tài khoản app'}
          sub={d.linked ? (d.level === 'M1' ? 'Đã đối chiếu giấy tờ' : 'Đã xác minh số điện thoại') : (d.pending?.length ? `Đang chờ bệnh nhân đồng ý (${d.pending.length})` : undefined)}
          right={d.linked ? <Badge tone="ok">Đã liên kết</Badge> : d.pending?.length ? <Badge tone="warn">Đang chờ</Badge> : <Badge tone="muted">Chưa</Badge>} />
        {d.linked ? (d.links || []).map((l) => <Item key={l.id} title={l.profile_hint || 'Tài khoản app'} sub={`${METHOD[l.method] || l.method} · ${dmy(l.created_at)}`} />) : null}
        {!d.linked && d.can_request ? <Item icon="qr" title="Liên kết tài khoản app" sub="Quét mã “Mã của tôi” trên app của bệnh nhân" onClick={() => { setOpen(true); setRes(null); setErr(''); }} /> : null}
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title="Liên kết tài khoản app">
        <div className="pa-stack">
          <p className="pa-muted">Nhờ bệnh nhân mở app, vào <b>Tài khoản › Mã của tôi</b> rồi quét mã QR hoặc gõ mã 6 ký tự. Liên kết chỉ có hiệu lực khi bệnh nhân bấm Đồng ý trên app.</p>
          <Scanner formats={['qr_code']} label="Quét mã QR trên app của bệnh nhân" placeholder="Hoặc gõ mã của bệnh nhân" once autoStart={false}
            onResult={(t) => setCode(palinkCode(t))} />
          <Field label="Mã của tôi (6 ký tự)"><Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={20} autoComplete="off" aria-label="Mã của tôi" /></Field>
          <div className="tt-check"><Check checked={idChecked} onChange={setIdChecked}>Đã đối chiếu CCCD/giấy tờ tùy thân của bệnh nhân</Check></div>
          {err ? <p className="tt-err" role="alert">{err}</p> : null}
          {res?.status === 'pending' ? <p role="status" className="pa-muted">Đã gửi. Nhờ bệnh nhân mở app, vào <b>Yêu cầu liên kết</b> và bấm Đồng ý{res.profile_hint ? <> (hồ sơ app: <b>{res.profile_hint}</b>)</> : null}.{res.dob_mismatch ? <span className="tt-warn"> Ngày sinh trong app khác hồ sơ này: kiểm tra lại đúng người.</span> : null}</p> : null}
          {res?.status === 'no_account' ? <p role="status" className="tt-warn">Số điện thoại này chưa có tài khoản app. In phiếu nhận hồ sơ ở bản đầy đủ để bệnh nhân tự nhận.</p> : null}
          <Btn block icon="link" busy={busy} disabled={palinkCode(code).length < 6} onClick={() => send(false)}>Gửi yêu cầu theo mã</Btn>
          {d.has_phone ? <Btn block kind="secondary" icon="phone" busy={busy} onClick={() => send(true)}>Gửi theo SĐT trong hồ sơ</Btn> : null}
        </div>
      </Sheet>
    </Section>
  );
}
