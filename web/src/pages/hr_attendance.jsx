// Chấm công/Phép: chấm công, QR, nghỉ phép, tăng ca, nghỉ bù, đề nghị tạm ứng, duyệt đơn.
// Tài khoản chưa liên kết hồ sơ nhân viên: hiện ghi chú ngay trong trang, không gọi các API "của tôi".
import { useState } from 'react';
import { api } from '../lib/api.js';
import { formData } from '../lib/form.js';
import { useApi } from '../lib/hooks.js';
import { money } from '../lib/format.js';
import { useSession } from '../lib/session.js';
import { Button, Card, Field, FormGrid, Muted, Select, Stat, Stats, Table, Tag, Toolbar, promptBox, toast } from '../ui/index.js';
import { LEGAL, REQ_STATUS, StatusTag, Unlinked, WhenReady, useDo, useLinked } from './hr-pay/common.jsx';

const LTYPE = { annual: 'Phép năm', sick: 'Ốm', unpaid: 'Không lương', wedding: 'Cưới', funeral: 'Tang', other: 'Khác', comp: 'Nghỉ bù' };
const DTYPE = { weekday: 'Ngày thường', weekly_off: 'Nghỉ hàng tuần', holiday: 'Lễ/Tết' };

// Mã định danh thiết bị (không phải dữ liệu bệnh nhân) giữ trên máy này để đăng ký chấm công QR
function deviceFp() {
  try {
    const old = localStorage.getItem('hr_device_fp');
    if (old) return old;
    const v = 'dev-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem('hr_device_fp', v);
    return v;
  } catch { return 'dev-tam-' + Date.now().toString(36); }
}

export default function HrAttendance() {
  const { hasRole } = useSession();
  const isHr = hasRole('hr') || hasRole('manager');
  const link = useLinked();
  const L = link.linked;
  const bal = useApi(L ? '/api/hr/leaves/balance' : null);
  const att = useApi(L ? '/api/hr/attendance' : null);
  const comp = useApi(L ? '/api/hr/overtime/comp-balance' : null);
  const advBal = useApi(L ? '/api/hr/advances/balance' : null);
  const devs = useApi(L ? '/api/hr/trusted-devices' : null);
  const leaves = useApi(link.ready ? '/api/hr/leaves' : null);
  const ot = useApi(link.ready ? '/api/hr/overtime' : null);
  const adv = useApi(link.ready ? '/api/hr/advances' : null);
  const reloadAll = () => { bal.reload(); att.reload(); comp.reload(); advBal.reload(); devs.reload(); leaves.reload(); ot.reload(); adv.reload(); };
  const [run, busy] = useDo(reloadAll);
  const [fp] = useState(deviceFp);
  const [qr, setQr] = useState('');
  const myDev = (devs.data || []).find((d) => d.fingerprint === fp);

  const submit = (url, ok, fix) => async (e) => {
    e.preventDefault();
    const f = e.currentTarget, b = formData(f);
    if (fix) fix(b);
    if (await run(() => api(url, 'POST', b), ok)) f.reset();
  };
  const qrGo = () => {
    const token = qr.trim();
    if (!token) { toast('Dán mã QR', true); return; }
    const send = (pos) => run(() => api('/api/hr/attendance/qr', 'POST', { token, device_id: fp, lat: pos?.coords.latitude, lng: pos?.coords.longitude }),
      (r) => (r.status === 'pending' ? 'Chờ duyệt: ' + r.flags.join('; ') : `Đã chấm công lúc ${r.server_time}`));
    if (navigator.geolocation) navigator.geolocation.getCurrentPosition(send, () => send(null), { timeout: 5000 });
    else send(null);
  };
  const cancelLeave = async (l) => {
    const reason = isHr ? await promptBox('Lý do hủy:', { required: true }) : '';
    if (isHr && !reason) return;
    run(() => api(`/api/hr/leaves/${l.id}/cancel`, 'POST', { reason }), 'Đã hủy đơn');
  };
  const decideLeave = (l, approve) => run(() => api(`/api/hr/leaves/${l.id}/decide`, 'POST', { approve }), (r) => {
    const n = (r.affected_visits?.length || 0) + (r.affected_appointments?.length || 0);
    return n ? `Có ${n} lịch hẹn/lượt khám của bác sĩ bị ảnh hưởng` : 'Đã xử lý';
  });

  return (
    <WhenReady link={link}>
      {L && bal.data ? (
        <Stats>
          <Stat label={`Phép năm ${bal.data.year} còn lại`} value={`${bal.data.remaining}/${bal.data.quota} ngày`} />
          <Stat label="Nghỉ bù còn lại" value={`${comp.data ? comp.data.remaining_hours : 0} giờ`} />
          <Stat label="Còn được ứng" value={advBal.data ? money(advBal.data.available) : '-'} />
        </Stats>
      ) : !L && <Card><Unlinked icon="clock" /></Card>}

      {L && (
        <Card title="Chấm công" icon="clock">
          <Toolbar>
            <Button variant="pri" icon="check" id="chk" busy={busy} onClick={() => run(() => api('/api/hr/attendance/check', 'POST', {}), (r) => `Đã chấm công ${r.type === 'in' ? 'vào' : 'ra'} lúc ${r.time}`)}>Chấm công vào/ra</Button>
            <input id="qr" value={qr} onChange={(e) => setQr(e.target.value)} placeholder="Dán mã QR đang hiển thị tại quầy" aria-label="Mã QR" />
            <Button variant="ghost" icon="scan" id="qrgo" onClick={qrGo}>Chấm công bằng QR</Button>
            {myDev
              ? <Tag tone={myDev.status === 'approved' ? 'ok' : 'warn'}>Thiết bị: {myDev.status === 'approved' ? 'đã đăng ký' : 'chờ duyệt'}</Tag>
              : <Button variant="ghost" icon="phone" id="regdev" busy={busy} onClick={() => run(() => api('/api/hr/trusted-devices', 'POST', { fingerprint: fp, label: navigator.userAgent.slice(0, 60) }), 'Đã gửi đăng ký, chờ nhân sự duyệt')}>Đăng ký thiết bị này</Button>}
          </Toolbar>
          <Table
            rows={(att.data || []).slice(-10)}
            empty="Chưa có dữ liệu chấm công"
            emptyIcon="clock"
            columns={[
              { key: 'work_date', label: 'Ngày' }, { key: 'check_in', label: 'Vào' }, { key: 'check_out', label: 'Ra' },
              { key: 'late_min', label: 'Trễ (phút)', num: true, render: (a) => a.late_min || 0 }, { key: 'source', label: 'Nguồn' },
            ]}
          />
        </Card>
      )}

      <Card title="Đơn nghỉ phép" icon="calendar-check">
        {L && (
          <form onSubmit={submit('/api/hr/leaves', (r) => r.warning || 'Đã gửi đơn', (b) => { b.convert_unpaid = !!b.convert_unpaid; })} id="leave-form">
            <FormGrid>
              <Field label="Loại"><Select name="type" options={LTYPE} /></Field>
              <Field label="Từ ngày"><input name="from_date" type="date" required /></Field>
              <Field label="Đến ngày"><input name="to_date" type="date" required /></Field>
              <Field label="Lý do"><input name="reason" /></Field>
              <label><input type="checkbox" name="convert_unpaid" /> Phần vượt quỹ phép chuyển nghỉ không lương</label>
              <div><Button variant="pri" type="submit" icon="plus" busy={busy}>Gửi đơn</Button></div>
            </FormGrid>
          </form>
        )}
        <Table
          rows={leaves.data || []}
          empty="Chưa có đơn nghỉ"
          emptyIcon="calendar-check"
          columns={[
            { key: 'full_name', label: 'Nhân viên', render: (l) => l.full_name || '' },
            { key: 'type', label: 'Loại', render: (l) => LTYPE[l.type] || l.type },
            { key: 'range', label: 'Thời gian', render: (l) => `${l.from_date} → ${l.to_date}` },
            { key: 'days', label: 'Ngày', num: true },
            { key: 'status', label: 'Trạng thái', render: (l) => <><StatusTag status={l.status} map={REQ_STATUS} />{l.note && <span className="muted"> {l.note}</span>}</> },
            {
              key: 'act', label: '',
              render: (l) => (
                <div className="toolbar">
                  {isHr && l.status === 'pending' && <Button variant="pri" data-act="leave-ok" disabled={busy} onClick={() => decideLeave(l, true)}>Duyệt</Button>}
                  {isHr && l.status === 'pending' && <Button variant="ghost" disabled={busy} onClick={() => decideLeave(l, false)}>Từ chối</Button>}
                  {['pending', 'approved'].includes(l.status) && (l.status === 'pending' || isHr) && <Button variant="ghost" disabled={busy} onClick={() => cancelLeave(l)}>Hủy đơn</Button>}
                </div>
              ),
            },
          ]}
        />
      </Card>

      <Card title="Tăng ca" icon="timer">
        {L && (
          <form onSubmit={submit('/api/hr/overtime', (r) => r.warning || 'Đã gửi', (b) => { b.night = !!b.night; b.consent = !!b.consent; })} id="ot-form">
            <FormGrid>
              <Field label="Ngày"><input name="work_date" type="date" required /></Field>
              <Field label="Số giờ"><input name="hours" type="number" step="0.5" min="0" required /></Field>
              <Field label="Loại ngày"><Select name="day_type" options={DTYPE} /></Field>
              <Field label="Hình thức"><Select name="settle" options={[['pay', 'Trả tiền'], ['comp', 'Nghỉ bù (không tính tiền)']]} /></Field>
              <label><input name="night" type="checkbox" /> Làm thêm vào ban đêm (+20%)</label>
              <label><input name="consent" type="checkbox" /> Người lao động đồng ý làm thêm giờ</label>
              <div><Button variant="pri" type="submit" icon="plus" busy={busy}>Gửi</Button></div>
            </FormGrid>
          </form>
        )}
        <Table
          rows={ot.data || []}
          empty="Chưa có đơn tăng ca"
          emptyIcon="timer"
          columns={[
            { key: 'full_name', label: 'Nhân viên', render: (o) => o.full_name || '' },
            { key: 'work_date', label: 'Ngày' },
            { key: 'hours', label: 'Giờ', num: true },
            { key: 'day_type', label: 'Loại', render: (o) => `${DTYPE[o.day_type] || o.day_type}${o.night ? ' (đêm)' : ''}` },
            { key: 'settle', label: 'Hình thức', render: (o) => (o.settle === 'comp' ? 'Nghỉ bù' : 'Trả tiền') },
            { key: 'status', label: 'Trạng thái', render: (o) => <StatusTag status={o.status} map={REQ_STATUS} /> },
            {
              key: 'act', label: '',
              render: (o) => isHr && o.status === 'pending' && (
                <div className="toolbar">
                  <Button variant="pri" data-act="ot-ok" disabled={busy} onClick={() => run(() => api(`/api/hr/overtime/${o.id}/decide`, 'POST', { approve: true }), 'Đã duyệt')}>Duyệt</Button>
                  <Button variant="ghost" disabled={busy} onClick={() => run(() => api(`/api/hr/overtime/${o.id}/decide`, 'POST', { approve: false }), 'Đã từ chối')}>Từ chối</Button>
                </div>
              ),
            },
          ]}
        />
        <Muted>{LEGAL.overtime}</Muted>
      </Card>

      <Card title="Tạm ứng lương" icon="banknote">
        {L && (
          <form onSubmit={submit('/api/hr/advances', 'Đã gửi đề nghị, chờ duyệt')} id="adv-form">
            <FormGrid>
              <Field label="Số tiền (VND)"><input name="amount" type="number" min="1" required /></Field>
              <Field label="Số kỳ trừ"><input name="installments" type="number" min="1" max="12" defaultValue={1} /></Field>
              <Field label="Lý do"><input name="reason" /></Field>
              <div><Button variant="pri" type="submit" icon="plus" busy={busy}>Đề nghị ứng</Button></div>
            </FormGrid>
          </form>
        )}
        <Table
          rows={adv.data || []}
          empty="Chưa có khoản tạm ứng"
          emptyIcon="banknote"
          columns={[
            { key: 'full_name', label: 'Nhân viên', render: (a) => a.full_name || '' },
            { key: 'amount', label: 'Số tiền', num: true, render: (a) => money(a.amount) },
            { key: 'repaid', label: 'Đã trừ', num: true, render: (a) => money(a.repaid) },
            { key: 'status', label: 'Trạng thái', render: (a) => <StatusTag status={a.status} map={REQ_STATUS} /> },
            { key: 'reason', label: 'Lý do', render: (a) => a.reason || '' },
          ]}
        />
      </Card>
    </WhenReady>
  );
}
