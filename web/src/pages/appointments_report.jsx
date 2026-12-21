// Báo cáo tiếp đón (TD-27): lượt đăng ký theo giờ/ngày/nguồn, thời gian chờ, lấp đầy lịch bác sĩ, bỏ hẹn, bệnh nhân mới/cũ, hiệu suất lễ tân.
import { useState } from 'react';
import { clinic } from '../lib/api.js';
import { addDays, qs, today } from '../lib/format.js';
import { formData } from '../lib/form.js';
import { useApi } from '../lib/hooks.js';
import { Async, Button, Card, Empty, Field, Icon, Select, Stat, Stats, Table } from '../ui/index.js';

export default function AppointmentsReport() {
  const rooms = useApi('/api/reception/rooms');
  const branches = useApi('/api/public/booking/branches');
  const [f, setF] = useState({ from: addDays(today(), -6), to: today(), branch_id: '', room: '' });
  const rep = useApi('/api/reception/report' + qs(f));
  const bl = branches.data?.branches || [];
  const xl = '/api/reception/report' + qs({ ...f, clinic: clinic(), format: 'xlsx' });

  return (
    <div data-page="appointments_report">
      <form className="toolbar noprint" onSubmit={(e) => { e.preventDefault(); setF(formData(e.currentTarget)); rep.reload(); }}>
        <Field label="Từ"><input type="date" name="from" defaultValue={f.from} /></Field>
        <Field label="Đến"><input type="date" name="to" defaultValue={f.to} /></Field>
        {bl.length > 1 && <Field label="Cơ sở"><Select name="branch_id" options={bl.map((b) => [b.id, b.name])} placeholder="Tất cả" /></Field>}
        <Field label="Phòng/chuyên khoa"><Select name="room" options={(rooms.data || []).map((r) => [r.code, r.name || r.code])} placeholder="Tất cả" /></Field>
        <Button variant="pri" type="submit" icon="refresh">Xem</Button>
        <a className="ghost" role="button" href={xl} download><Icon name="download" size={16} /> Xuất Excel</a>
        <Button variant="ghost" icon="printer" onClick={() => window.print()}>In / lưu PDF</Button>
      </form>
      <Async state={rep}>{(r) => <Report r={r} />}</Async>
    </div>
  );
}

function Report({ r }) {
  const R = r.registrations;
  const max = Math.max(1, ...R.by_hour.map((x) => x.n));
  return (
    <>
      <Stats>
        <Stat label="Lượt đăng ký" value={R.total} />
        <Stat label="Chờ trung bình (phút)" value={r.wait.avg_minutes ?? '—'} />
        <Stat label="Tỷ lệ bỏ hẹn" value={`${r.no_show.rate}%`} />
        <Stat label="Bệnh nhân mới / cũ" value={`${r.patients.new} / ${r.patients.returning}`} />
        <Stat label="Hồ sơ trùng đã gộp" value={r.merged_duplicates} />
      </Stats>
      <div className="grid">
        <Card title="Theo nguồn đăng ký">
          <Table rowKey="k" rows={Object.entries(R.by_source).map(([k, n]) => ({ k, n }))} empty="Chưa có dữ liệu" columns={[
            { key: 'k', label: 'Nguồn', render: (x) => r.sources[x.k] || { app: 'App bệnh nhân', zalo: 'Zalo' }[x.k] || x.k },
            { key: 'n', label: 'Lượt', num: true },
          ]} />
        </Card>
        <Card title="Theo giờ trong ngày">
          {R.total ? (
            <>
              <div className="hours" style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 110 }} role="img" aria-label="Số lượt theo giờ">
                {R.by_hour.map((x) => (
                  <span key={x.hour} title={`${x.hour}:00 — ${x.n} lượt`}
                    style={{ flex: 1, background: 'var(--brand)', minHeight: x.n ? 3 : 1, height: `${Math.round(100 * x.n / max)}%`, opacity: x.n ? 1 : 0.15 }} />
                ))}
              </div>
              <div className="muted" style={{ display: 'flex', justifyContent: 'space-between' }}><span>0h</span><span>12h</span><span>23h</span></div>
            </>
          ) : <Empty text="Chưa có lượt đăng ký" icon="chart" />}
        </Card>
      </div>
      <Card title="Theo ngày">
        <Table rows={R.by_day} rowKey="date" empty={<Empty text="Chưa có dữ liệu" icon="calendar" />} columns={[
          { key: 'date', label: 'Ngày' }, { key: 'n', label: 'Lượt', num: true },
        ]} />
      </Card>
      <Card title="Lấp đầy lịch bác sĩ">
        <Table rows={r.schedule_fill} rowKey="doctor" empty={<Empty text="Chưa có bác sĩ" icon="stethoscope" />} columns={[
          { key: 'doctor', label: 'Bác sĩ' },
          { key: 'booked_minutes', label: 'Phút đã đặt', num: true },
          { key: 'capacity_minutes', label: 'Phút ca làm', num: true },
          { key: 'rate', label: 'Lấp đầy', num: true, render: (x) => `${x.rate}%` },
        ]} />
      </Card>
      <Card title="Hiệu suất tiếp đón">
        <Table rows={r.by_receptionist} rowKey="user" empty={<Empty text="Chưa có dữ liệu" icon="users" />} columns={[
          { key: 'user', label: 'Người tạo lượt' },
          { key: 'visits', label: 'Lượt', num: true },
          { key: 'avg_wait_minutes', label: 'Chờ TB (phút)', num: true, render: (x) => x.avg_wait_minutes ?? '—' },
        ]} />
      </Card>
    </>
  );
}
