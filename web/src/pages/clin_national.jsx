// Đơn thuốc quốc gia: theo dõi đơn đã gửi / chưa gửi / lỗi liên thông (chế độ mô phỏng, cần đăng ký với cơ quan quản lý để dùng thật).
import { useState } from 'react';
import { api } from '../lib/api.js';
import { date, qs } from '../lib/format.js';
import { useAction, useApi } from '../lib/hooks.js';
import { Async, Button, Card, Empty, Select, Stat, Stats, Table, Tag, Toolbar, toast } from '../ui/index.js';
import { A } from './clinical/common.js';

const NAT = `${A}/national`;
const ST = { pending: ['warn', 'Chưa gửi'], sent: ['ok', 'Đã gửi'], error: ['warn', 'Lỗi, sẽ thử lại'], failed: ['bad', 'Lỗi, quá số lần tự động'] };

export default function ClinNational() {
  const [status, setStatus] = useState('');
  const st = useApi(`${NAT}/queue${qs({ status })}`);
  const [retry, retrying] = useAction(async () => {
    const x = await api(`${NAT}/retry`, 'POST', {});
    toast(`Đã xử lý ${x.processed} đơn, gửi được ${x.sent}`);
  }, { after: st.reload });
  const [resend] = useAction(async (it) => {
    const x = await api(`${NAT}/${it.id}/resend`, 'POST', {});
    toast(x.ok ? 'Đã gửi' : `Chưa gửi được: ${x.error}`, !x.ok);
  }, { after: st.reload });

  return (
    <div data-page="clin_national">
      <Async state={st}>
        {(r) => (
          <>
            <Stats>
              {Object.entries(ST).map(([k, v]) => <Stat key={k} label={v[1]} value={r.summary[k] ?? 0} tone={k === 'failed' && r.summary[k] ? 'bad' : undefined} />)}
            </Stats>
            <Toolbar>
              <Select value={status} onChange={(e) => setStatus(e.target.value)} options={Object.fromEntries(Object.entries(ST).map(([k, v]) => [k, v[1]]))} placeholder="Mọi trạng thái" aria-label="Lọc trạng thái" />
              <Button icon="refresh" busy={retrying} onClick={retry}>Thử gửi lại các đơn đến hạn</Button>
              <span className="grow" />
              <Tag tone={r.mode === 'mock' ? 'warn' : 'ok'}>{r.mode === 'mock' ? 'Chế độ mô phỏng: chưa gửi tới hệ thống thật' : 'Chế độ ' + r.mode}</Tag>
            </Toolbar>
            <Card>
              <Table rows={r.items} empty={<Empty text="Chưa có đơn nào trong hàng đợi liên thông" icon="pill" />} columns={[
                { key: 'rx_code', label: 'Mã đơn' },
                { key: 'patient_name', label: 'Bệnh nhân' },
                { key: 'doctor_name', label: 'Bác sĩ' },
                { key: 'issued_at', label: 'Lúc kê', render: (x) => date(x.issued_at) },
                { key: 'national_rx_code', label: 'Mã liên thông', render: (x) => x.national_rx_code || '' },
                { key: 'status', label: 'Trạng thái', render: (x) => <Tag tone={ST[x.status][0]}>{ST[x.status][1]}</Tag> },
                { key: 'attempts', label: 'Số lần', num: true, render: (x) => `${x.attempts}/${r.max_attempts}` },
                { key: 'last_error', label: 'Lỗi / thử lại lúc', className: 'muted', render: (x) => `${x.last_error || ''} ${x.next_try_at ? date(x.next_try_at) : ''}` },
                { key: 'act', label: '', render: (x) => (x.status !== 'sent' ? <Button icon="upload" iconSize={14} onClick={() => resend(x)}>Gửi lại</Button> : null) },
              ]} />
            </Card>
            <p className="muted">Đơn lỗi tự gửi lại tối đa {r.max_attempts} lần (giãn cách tăng dần); quá số lần thì chuyển "Lỗi, quá số lần tự động" và cần gửi lại thủ công.</p>
          </>
        )}
      </Async>
    </div>
  );
}
