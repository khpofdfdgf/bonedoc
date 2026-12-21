// Khung "Liên kết tài khoản app bệnh nhân" trong chi tiết bệnh nhân (trang patients): trạng thái, liên kết theo "Mã của tôi"/SĐT (cách B),
// in phiếu nhận hồ sơ có QR (cách A), hủy liên kết (quản lý). Ẩn hẳn khi gói/chế độ không hỗ trợ app bệnh nhân.
// API: /api/pa-link/* (modules/pa_link.js). Mã bệnh nhân (patient_id) lấy từ hồ sơ đang mở, bệnh nhân không bao giờ gửi mã này.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useInterval, useApi } from '../../lib/hooks.js';
import { esc } from '../../lib/format.js';
import { printHtml } from '../../lib/print.js';
import { useSession } from '../../lib/session.js';
import { Button, Card, Field, Tag, promptBox, toast } from '../../ui/index.js';
import { dmyLocal } from '../../patient/lk/util.js';
import QrScan from './QrScan.jsx';
import { sizeSvg } from './common.jsx';

const METHOD = { claim: 'bệnh nhân tự nhận', staff: 'nhân viên đồng bộ', booking: 'từ lịch đặt trên app' };

// In phiếu nhận hồ sơ: QR + mã gõ tay + hướng dẫn. Mọi dữ liệu qua esc(); SVG do máy chủ tạo.
export function printClaimSlip(s) {
  const steps = ['Tải/mở app bệnh nhân của phòng khám và đăng nhập bằng số điện thoại của bạn.', 'Vào Tài khoản, chọn "Nhận hồ sơ bằng mã" (hoặc quét mã QR bên cạnh).', 'Nhập ngày sinh của người bệnh và mã xác thực gửi về số điện thoại đã đăng ký tại phòng khám.'];
  printHtml(`Phiếu nhận hồ sơ ${s.patient.code}`,
    `<div style="max-width:340px;font-size:13px"><h3 style="margin:0 0 4px;text-align:center">${esc(s.clinic.name)}</h3>`
    + `<div style="text-align:center;font-weight:700;margin-bottom:6px">PHIẾU NHẬN HỒ SƠ TRÊN APP BỆNH NHÂN</div>`
    + `<div>Bệnh nhân: <b>${esc(s.patient.full_name)}</b> (${esc(s.patient.code)})</div>`
    + (s.qr_svg ? `<div style="width:170px;margin:8px auto">${sizeSvg(s.qr_svg, 170)}</div>` : '')
    + `<div style="text-align:center;font:700 17px ui-monospace,Consolas,monospace;letter-spacing:.04em;margin-bottom:6px">${esc(s.code)}</div>`
    + `<ol style="padding-left:18px;margin:6px 0">${steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>`
    + `<div style="font-size:12px;color:#444">Mã dùng một lần, hết hạn ngày ${esc(dmyLocal(s.expires_at))}. Không đưa mã này cho người khác. Nhập sai 5 lần mã sẽ bị hủy.</div></div>`,
    { css: 'body{font-family:system-ui,"Segoe UI",sans-serif}', features: 'width=420,height=620' });
}

export default function AppLinkPanel({ patient, onChanged }) {
  const { hasFeature, hasRole } = useSession();
  const on = hasFeature('patient_app');
  const st = useApi(on ? `/api/pa-link/patients/${patient.id}` : null);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState('code');
  const [code, setCode] = useState('');
  const [idChecked, setIdChecked] = useState(false);
  const [busy, setBusy] = useState('');
  const [res, setRes] = useState(null);
  const d = st.data;
  useInterval(() => { if (d?.pending?.length) st.reload(); }, 8000);
  if (!on || st.error || !d || d.platform === false) return null;   // gói không có app, chế độ một phòng khám, hoặc không đủ quyền: không hiện

  const run = async (key, fn) => { setBusy(key); try { return await fn(); } catch { return undefined; } finally { setBusy(''); } };
  const slip = () => run('slip', async () => {
    const s = await api(`/api/pa-link/patients/${patient.id}/claim-slip`, 'POST', {});
    printClaimSlip(s);
  });
  const send = (e) => {
    e.preventDefault();
    run('req', async () => {
      const r = await api(`/api/pa-link/patients/${patient.id}/request`, 'POST', mode === 'code' ? { code, id_checked: idChecked } : { id_checked: idChecked });
      setRes(r);
      if (r.status === 'pending') { toast('Đã gửi yêu cầu cho bệnh nhân'); setCode(''); }
      st.reload(); onChanged?.();
    });
  };
  const unlink = async () => {
    const reason = await promptBox('Lý do hủy liên kết (ghi nhật ký). Bệnh án vẫn được giữ, chỉ ngừng hiện trên app:', { required: true });
    if (!reason) return;
    await run('unlink', async () => { await api(`/api/pa-link/patients/${patient.id}/unlink`, 'POST', { reason }); toast('Đã hủy liên kết'); st.reload(); onChanged?.(); });
  };

  return (
    <Card title="Liên kết tài khoản app bệnh nhân" icon="link" actions={!d.linked && d.can_request ? <Button icon="link" onClick={() => { setOpen(!open); setRes(null); }}>Liên kết tài khoản app</Button> : null}>
      <div data-applink={d.linked ? 'linked' : 'none'}>
        <p>
          {d.linked
            ? <Tag tone="ok">{d.level === 'M1' ? 'Đã liên kết (M1: đã đối chiếu giấy tờ)' : 'Đã liên kết (M0: đã xác minh SĐT)'}</Tag>
            : <Tag>Chưa liên kết</Tag>}
          {d.pending?.length > 0 && <> <Tag tone="warn">Đang chờ bệnh nhân đồng ý ({d.pending.length})</Tag></>}
        </p>
        {d.linked && d.links.map((l) => (
          <p key={l.id} className="muted">Tài khoản app: {l.profile_hint || '—'} · {METHOD[l.method] || l.method} · {dmyLocal(l.created_at)}</p>
        ))}
        <div className="toolbar">
          {!d.linked && <Button variant="ghost" icon="printer" busy={busy === 'slip'} onClick={slip} title="In phiếu có mã QR để bệnh nhân tự nhận hồ sơ trên app">In phiếu nhận hồ sơ</Button>}
          {d.linked && d.can_unlink && <Button variant="danger" icon="x" busy={busy === 'unlink'} onClick={unlink}>Hủy liên kết</Button>}
          {!d.linked && !d.has_phone && <span className="warn">Hồ sơ chưa có SĐT di động: bệnh nhân chưa tự nhận hồ sơ bằng phiếu được.</span>}
        </div>
      </div>

      {open && !d.linked && (
        <form onSubmit={send} className="stack" aria-label="Gửi yêu cầu liên kết">
          <p className="muted">Bệnh nhân đã có app: nhờ họ mở <b>Tài khoản &gt; Mã của tôi</b>. Quét mã QR hoặc nhập mã 6 ký tự; hoặc gửi theo SĐT lưu trong hồ sơ. Bệnh nhân bấm đồng ý trên app thì liên kết mới có hiệu lực.</p>
          <p>
            <label><input type="radio" name="lk-mode" checked={mode === 'code'} onChange={() => setMode('code')} /> Theo "Mã của tôi"</label>{' '}
            <label><input type="radio" name="lk-mode" checked={mode === 'phone'} onChange={() => setMode('phone')} disabled={!d.has_phone} /> Theo SĐT trong hồ sơ</label>
          </p>
          {mode === 'code' && (
            <>
              <QrScan label="Quét mã QR trên app của bệnh nhân" placeholder="Quét hoặc gõ mã" onText={(t) => setCode(String(t).replace(/^PALINK:/i, '').trim().toUpperCase())} />
              <Field label="Mã của tôi (6 ký tự)"><input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={16} autoComplete="off" aria-label="Mã của tôi" /></Field>
            </>
          )}
          <p><label><input type="checkbox" checked={idChecked} onChange={(e) => setIdChecked(e.target.checked)} /> Đã đối chiếu CCCD/giấy tờ tùy thân của bệnh nhân</label></p>
          <div className="toolbar">
            <Button variant="pri" type="submit" icon="link" busy={busy === 'req'} disabled={mode === 'code' && code.trim().length < 6}>Gửi yêu cầu</Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>Đóng</Button>
          </div>
        </form>
      )}
      {res?.status === 'pending' && (
        <p role="status" className="muted">Đã gửi. Nhờ bệnh nhân mở app, vào <b>Yêu cầu liên kết</b> và bấm Đồng ý{res.profile_hint ? <> (hồ sơ app: <b>{res.profile_hint}</b>)</> : null}.
          {res.dob_mismatch ? <span className="warn"> Ngày sinh trong app khác hồ sơ này: kiểm tra lại đúng người.</span> : null}</p>
      )}
      {res?.status === 'no_account' && <p role="status" className="warn">Số điện thoại này chưa có tài khoản app. Hãy in phiếu nhận hồ sơ để bệnh nhân tự nhận.</p>}
    </Card>
  );
}
