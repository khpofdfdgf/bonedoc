// Gọi lại bỏ hẹn (TD-22): bệnh nhân vắng hẹn / mất dấu tái khám, ghi kết quả từng cuộc gọi, tỷ lệ bỏ hẹn.
import { useState } from 'react';
import { api, clinic } from '../lib/api.js';
import { formData } from '../lib/form.js';
import { addDays, date, qs, today } from '../lib/format.js';
import { useAction, useApi } from '../lib/hooks.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Empty, Field, Icon, Select, Stat, Stats, Table, Tag, Toolbar } from '../ui/index.js';

const RES = { no_answer: 'Không nghe máy', rescheduled: 'Hẹn lại', refused: 'Từ chối' };

export default function FollowupsRecall() {
  const { hasRole } = useSession();
  const isMgr = hasRole('manager');
  const [days, setDays] = useState('30');
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState(null);
  const list = useApi('/api/reception/recall-list' + qs({ days, all }));
  const from = addDays(today(), -29);
  const to = today();
  const stats = useApi(isMgr ? `/api/reception/noshow-stats?from=${from}&to=${to}` : null);

  const reloadAll = () => { list.reload(); stats.reload(); };
  const [save, saving] = useAction(async (x, o) => api('/api/reception/callbacks', 'POST', { ...o, [x.kind === 'noshow' ? 'appointment_id' : 'followup_id']: x.ref_id }),
    { ok: 'Đã ghi kết quả cuộc gọi', after: () => { setOpen(null); list.reload(); } });

  const columns = [
    { key: 'flag', label: 'Ưu tiên', render: (x) => (
      <>{x.severe && <Tag tone="bad">bệnh nặng</Tag>} {x.flag && <Tag tone="warn">vắng {x.consecutive_no_shows} lần: cọc/xác nhận ĐT</Tag>}</>
    ) },
    { key: 'p', label: 'Bệnh nhân', render: (x) => `${x.patient_code} ${x.full_name}` },
    { key: 'phone', label: 'SĐT' },
    { key: 'kind', label: 'Loại', render: (x) => (x.kind === 'noshow' ? 'Vắng hẹn' : x.lost ? 'Mất dấu tái khám' : 'Quá hạn tái khám') },
    { key: 'due', label: 'Hạn / giờ hẹn', render: (x) => date(x.due) },
    { key: 'reason', label: 'Lý do hẹn' },
    { key: 'reminders_sent', label: 'Đã nhắc', num: true },
    { key: 'attempts', label: 'Đã gọi', num: true },
    { key: 'last', label: 'Kết quả gần nhất', render: (x) => (x.last_result ? RES[x.last_result] + (x.last_note ? ' · ' + x.last_note : '') : '—') },
    { key: 'act', label: '', render: (x) => <Button icon="phone" onClick={() => setOpen(x)}>Ghi cuộc gọi</Button> },
  ];

  return (
    <div data-page="followups_recall">
      <Toolbar>
        <Field label="Trong"><Select value={days} onChange={(e) => setDays(e.target.value)} options={{ 14: '14 ngày', 30: '30 ngày', 90: '90 ngày' }} /></Field>
        <label><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Hiện cả ca đã xử lý</label>
        <Button icon="refresh" onClick={reloadAll}>Xem</Button>
      </Toolbar>

      {open && (
        <form className="card" onSubmit={(e) => { e.preventDefault(); save(open, formData(e.currentTarget)); }}>
          <h3>Kết quả cuộc gọi: {open.patient_code} {open.full_name}</h3>
          <div className="form-grid">
            <Field label="Kết quả"><Select name="result" options={RES} autoFocus /></Field>
            <Field label="Ghi chú"><input name="note" maxLength={300} /></Field>
          </div>
          <Toolbar>
            <Button variant="pri" type="submit" icon="save" busy={saving}>Lưu</Button>
            <Button variant="ghost" onClick={() => setOpen(null)}>Đóng</Button>
          </Toolbar>
        </form>
      )}

      <Async state={list}>
        {(d) => <Card><Table rows={d.items} rowKey={(x) => `${x.kind}-${x.ref_id}`} columns={columns} empty={<Empty text="Không có bệnh nhân cần gọi lại" icon="phone" />} /></Card>}
      </Async>

      {isMgr && <Async state={stats}>{(s) => <NoShowStats s={s} xl={`/api/reception/noshow-stats${qs({ from, to, clinic: clinic(), format: 'xlsx' })}`} />}</Async>}
    </div>
  );
}

function NoShowStats({ s, xl }) {
  const tbl = (title, rows) => (
    <Card title={title}>
      <Table rows={rows.slice(0, 8)} rowKey="label" empty={<Empty text="Chưa có dữ liệu" icon="chart" />} columns={[
        { key: 'label', label: title },
        { key: 'total', label: 'Tổng lịch', num: true },
        { key: 'no_show', label: 'Vắng', num: true },
        { key: 'rate', label: 'Tỷ lệ', num: true, render: (r) => `${r.rate}%` },
      ]} />
    </Card>
  );
  return (
    <>
      <Stats>
        <Stat label="Tỷ lệ bỏ hẹn 30 ngày" value={`${s.rate}%`} />
        <Stat label="Lịch vắng" value={`${s.no_show}/${s.total}`} />
        <Stat label="Bệnh nhân bị gắn cờ" value={s.flagged.length} />
      </Stats>
      <Toolbar><a className="ghost" role="button" href={xl} download><Icon name="download" size={16} /> Xuất Excel</a></Toolbar>
      <div className="grid">{tbl('Bác sĩ', s.by_doctor)}{tbl('Phòng/chuyên khoa', s.by_room)}{tbl('Khung giờ', s.by_hour)}{tbl('Kênh đặt', s.by_channel)}</div>
    </>
  );
}
