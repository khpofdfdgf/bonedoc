// Tái khám, thẻ "Sắp hết thuốc" (KB-26): đơn của người bệnh mạn tính hoặc đơn bác sĩ đánh dấu "đơn dài ngày" sắp hết thuốc,
// kèm trạng thái đã nhắc người bệnh. Quản lý chỉnh số ngày nhắc trước, bật / tắt và chạy nhắc ngay. API: /api/clinical/refills*.
import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { date, dmy } from '../lib/format.js';
import { useAction, useApi } from '../lib/hooks.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Empty, Field, Table, Tag, Toolbar } from '../ui/index.js';

const REASON = { long_term: 'Bác sĩ đánh dấu đơn dài ngày', chronic: 'Bệnh mạn tính đang theo dõi' };
const CH = { app: 'app', sms: 'SMS' };
const left = (n) => (n < 0 ? `Quá hạn ${-n} ngày` : n === 0 ? 'Hết hôm nay' : `Còn ${n} ngày`);
const noticeOf = (n) => {
  if (!n) return <Tag tone="warn">Chưa nhắc</Tag>;
  if (n.status === 'sent') return <Tag tone="ok">Đã nhắc qua {CH[n.channel] || 'app'} lúc {date(n.at)}</Tag>;
  if (n.status === 'failed') return <Tag tone="bad">Nhắc lỗi: {n.reason || 'không rõ'}</Tag>;
  return <Tag>Bỏ qua: {n.reason || 'không nhắc được'}</Tag>;
};

function Config({ onSaved }) {
  const cfg = useApi('/api/clinical/refills/config');
  const [days, setDays] = useState('');
  const [on, setOn] = useState(true);
  useEffect(() => { if (cfg.data) { setDays(String(cfg.data.days)); setOn(cfg.data.enabled); } }, [cfg.data]);
  const [save, saving] = useAction(async () => api('/api/clinical/refills/config', 'PUT', { days: Number(days), enabled: on }), { ok: 'Đã lưu cấu hình nhắc thuốc', after: () => { cfg.reload(); onSaved(); } });
  const [runNow, running] = useAction(async () => api('/api/clinical/refills/run', 'POST', {}), {
    ok: (r) => (r.disabled ? 'Đang tắt nhắc thuốc nên không gửi' : r.quiet ? 'Đang trong giờ yên tĩnh, để lần sau' : `Đã xét ${r.checked} đơn: nhắc qua app ${r.sent_app}, SMS ${r.sent_sms}, bỏ qua ${r.skipped}, chờ thử lại ${r.retry}`),
    after: onSaved,
  });
  if (!cfg.data) return null;
  return (
    <Toolbar>
      <Field label={`Nhắc trước khi hết thuốc (${cfg.data.min} đến ${cfg.data.max} ngày)`}>
        <input type="number" min={cfg.data.min} max={cfg.data.max} value={days} onChange={(e) => setDays(e.target.value)} aria-label="Số ngày nhắc trước" style={{ width: 90 }} />
      </Field>
      <label className="inline"><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} /> Bật nhắc thuốc</label>
      <Button variant="pri" icon="save" busy={saving} onClick={() => save()}>Lưu cấu hình</Button>
      <Button variant="ghost" icon="bell" busy={running} onClick={() => runNow()}>Nhắc ngay</Button>
    </Toolbar>
  );
}

export default function FollowupsRefill() {
  const { hasRole } = useSession();
  const st = useApi('/api/clinical/refills');
  const columns = [
    { key: 'end_date', label: 'Ngày hết thuốc', render: (x) => dmy(x.end_date) },
    { key: 'days_left', label: 'Còn lại', render: (x) => (x.days_left < 0 ? <Tag tone="bad">{left(x.days_left)}</Tag> : left(x.days_left)) },
    { key: 'patient', label: 'Bệnh nhân', render: (x) => `${x.patient_code} ${x.full_name}` },
    { key: 'prescription_code', label: 'Đơn thuốc' },
    { key: 'reason', label: 'Lý do theo dõi', render: (x) => REASON[x.reason] || x.reason },
    { key: 'notice', label: 'Đã nhắc', render: (x) => noticeOf(x.notice) },
  ];
  return (
    <div data-page="followups_refill">
      {hasRole('manager') && <Config onSaved={st.reload} />}
      <Async state={st}>
        {(d) => (
          <>
            <p className="muted">
              {d.enabled ? `Hệ thống nhắc người bệnh trước ${d.remind_days} ngày khi sắp hết thuốc, mỗi đơn một lần.` : 'Nhắc thuốc đang tắt: danh sách vẫn hiện nhưng hệ thống không gửi tin.'}
              {' '}Chỉ hiện người bệnh thuộc khu vực của bạn. Tin nhắc không ghi tên thuốc hay tên bệnh.
            </p>
            <Card><Table rows={d.items} columns={columns} empty={<Empty text="Chưa có đơn nào sắp hết thuốc" icon="pill" />} /></Card>
          </>
        )}
      </Async>
    </div>
  );
}
