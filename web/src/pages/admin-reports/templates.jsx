// Báo cáo tùy biến: tạo/sửa mẫu, chạy, xuất CSV. Lịch gửi báo cáo.
import { useEffect, useState } from 'react';
import { api, lookupUsers } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useSession } from '../../lib/session.js';
import { downloadUrl } from '../../lib/download.js';
import { Async, Button, Card, Empty, Field, FormGrid, Icon, Select, Table, Tag } from '../../ui/index.js';

const blank = (ds) => ({ id: null, name: '', dataset: ds?.key || '', period: '', shared: false, columns: [], group_by: [] });
const Checks = ({ items, value, onChange }) => (
  <div>
    {items.length ? items.map((c) => (
      <label key={c.key} className="inline" style={{ display: 'inline-flex', marginRight: 12 }}>
        <input type="checkbox" style={{ width: 'auto' }} checked={value.includes(c.key)}
          onChange={(e) => onChange(e.target.checked ? [...value, c.key] : value.filter((k) => k !== c.key))} /> {c.label}
      </label>
    )) : <span className="muted">Không có</span>}
  </div>
);

export function Templates() {
  const { user } = useSession();
  const ds = useApi('/api/adm/report-datasets');
  const list = useApi('/api/adm/report-templates');
  return (
    <Async state={ds}>
      {(dsList) => (
        <Async state={list}>
          {(tpls) => <TemplatesBody dsList={dsList} tpls={tpls} reload={list.reload} uid={user.id} />}
        </Async>
      )}
    </Async>
  );
}

function TemplatesBody({ dsList, tpls, reload, uid }) {
  const [form, setForm] = useState(() => blank(dsList[0]));
  const [res, setRes] = useState(null);
  const dsOf = (k) => dsList.find((d) => d.key === k);
  const d = dsOf(form.dataset) || dsList[0];
  const periods = dsList[0]?.periods || {};
  const set = (o) => setForm((f) => ({ ...f, ...o }));
  const [save, saving] = useAction(async () => {
    const o = { name: form.name, dataset: form.dataset, columns: form.columns, group_by: form.group_by, shared: form.shared ? 1 : 0, filters: form.period ? { period: form.period } : {} };
    return form.id ? api('/api/adm/report-templates/' + form.id, 'PUT', o) : api('/api/adm/report-templates', 'POST', o);
  }, { ok: 'Đã lưu mẫu báo cáo', after: () => { setForm(blank(dsList[0])); reload(); } });
  const [run, running] = useAction((id) => api(`/api/adm/report-templates/${id}/run`, 'POST', {}), { after: (r) => setRes(r) });

  const edit = (t) => setForm({ id: t.id, name: t.name, dataset: t.dataset, period: t.filters?.period || '', shared: !!t.shared, columns: t.columns || [], group_by: t.group_by || [] });
  return (
    <>
      <Card title="Tạo / sửa mẫu báo cáo">
        <form onSubmit={(e) => { e.preventDefault(); save(); }}>
          <FormGrid>
            <Field label="Tên mẫu"><input name="name" value={form.name} required maxLength={100} onChange={(e) => set({ name: e.target.value })} /></Field>
            <Field label="Tập dữ liệu">
              <Select name="dataset" value={form.dataset} options={dsList.map((x) => [x.key, x.label])} onChange={(e) => set({ dataset: e.target.value, columns: [], group_by: [] })} />
            </Field>
            <Field label="Kỳ báo cáo">
              <Select value={form.period} placeholder="Chọn ngày khi chạy" options={Object.entries(periods)} onChange={(e) => set({ period: e.target.value })} />
            </Field>
          </FormGrid>
          <fieldset><legend>Cột hiển thị (không chọn = tất cả)</legend>
            <Checks items={d.columns} value={form.columns} onChange={(v) => set({ columns: v })} /></fieldset>
          <fieldset><legend>Nhóm theo (tùy chọn)</legend>
            <Checks items={d.columns.filter((c) => d.groupable.includes(c.key))} value={form.group_by} onChange={(v) => set({ group_by: v })} /></fieldset>
          <label className="inline"><input type="checkbox" style={{ width: 'auto' }} checked={form.shared} onChange={(e) => set({ shared: e.target.checked })} /> Chia sẻ cho người khác chạy</label>
          <div className="toolbar">
            <Button variant="pri" type="submit" icon="save" busy={saving}>Lưu mẫu</Button>
            <Button variant="ghost" onClick={() => setForm(blank(dsList[0]))}>Mẫu mới</Button>
          </div>
        </form>
      </Card>
      <Card title="Mẫu của tôi và mẫu được chia sẻ">
        <Table
          rows={tpls}
          empty={<Empty text="Chưa có mẫu báo cáo" icon="list" />}
          columns={[
            { key: 'name', label: 'Tên' },
            { key: 'dataset_label', label: 'Tập dữ liệu' },
            { key: 'owner', label: 'Người tạo' },
            { key: 'shared', label: 'Chia sẻ', render: (t) => (t.shared ? <Tag tone="ok">Chia sẻ</Tag> : <Tag>Riêng</Tag>) },
            { key: 'act', label: '', render: (t) => (
              <div className="toolbar">
                <Button variant="ghost" icon="eye" disabled={running} onClick={() => run(t.id)}>Chạy</Button>
                <Button variant="ghost" icon="download" onClick={() => downloadUrl(`/api/adm/report-templates/${t.id}/run?format=csv`, `bao-cao-${t.id}.csv`)}>CSV</Button>
                <Button variant="ghost" icon="download" data-a="pdf" onClick={() => downloadUrl(`/api/adm/report-templates/${t.id}/run?format=pdf`, `bao-cao-${t.id}.pdf`).catch(() => {})}>Tải PDF</Button>
                {t.owner_id === uid && <Button variant="ghost" icon="edit" onClick={() => edit(t)}>Sửa</Button>}
              </div>
            ) },
          ]}
        />
      </Card>
      {res && (
        <Card title={res.template.name}>
          <Table
            rows={res.rows.slice(0, 200)}
            rowKey={(_, i) => i}
            empty={<Empty text="Không có dữ liệu trong kỳ" icon="list" />}
            columns={res.columns.map((c) => ({ key: c.key, label: c.label, render: (x) => (x[c.key] == null ? '' : String(x[c.key])) }))}
          />
          <p className="muted">
            {res.rows.length} dòng{res.rows.length > 200 ? ' (hiển thị 200 dòng đầu, tải CSV để xem đủ; PDF tối đa 5.000 dòng)' : ''}
            {res.truncated ? '; kết quả bị cắt ở giới hạn tối đa' : ''}. Chạy theo phạm vi dữ liệu của bạn.
          </p>
        </Card>
      )}
    </>
  );
}

const WEEKDAYS = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];
const FREQ = { daily: 'Hằng ngày', weekly: 'Hằng tuần', monthly: 'Hằng tháng' };
const when = (s) => `${FREQ[s.frequency]} lúc ${String(s.hour).padStart(2, '0')}:00${s.frequency === 'weekly' ? ', ' + WEEKDAYS[s.weekday] : ''}${s.frequency === 'monthly' ? ', ngày ' + s.day : ''}`;

export function Schedules() {
  const tpls = useApi('/api/adm/report-templates');
  const sc = useApi('/api/adm/report-schedules');
  const [users, setUsers] = useState([]);
  useEffect(() => { lookupUsers().then(setUsers, () => {}); }, []);
  const [runs, setRuns] = useState(null);
  const [due, dueBusy] = useAction(() => api('/api/adm/report-schedules/run-due', 'POST', {}), { ok: (r) => (r.due ? `Đã chạy ${r.due} lịch đến hạn` : 'Chưa có lịch nào đến hạn'), after: sc.reload });
  const [stop] = useAction((id) => api('/api/adm/report-schedules/' + id, 'DELETE'), { ok: 'Đã ngừng lịch', after: sc.reload });
  const [showRuns] = useAction(async (id) => setRuns(await api(`/api/adm/report-schedules/${id}/runs`)));
  return (
    <Async state={tpls}>
      {(tl) => (
        <Async state={sc}>
          {(s) => (
            <>
              <Card title="Tạo lịch gửi báo cáo">
                {tl.length ? <ScheduleForm tpls={tl} users={users} after={sc.reload} /> : <Empty text="Cần tạo mẫu báo cáo trước (tab Báo cáo tùy biến)" icon="list" />}
                <p className="muted">{s.note}</p>
              </Card>
              <Card title="Lịch đã tạo">
                <div className="toolbar"><Button variant="ghost" icon="refresh" busy={dueBusy} onClick={() => due()}>Chạy các lịch đến hạn</Button></div>
                <Table
                  rows={s.items}
                  empty={<Empty text="Chưa có lịch gửi" icon="calendar-clock" />}
                  columns={[
                    { key: 'template', label: 'Mẫu', render: (x) => x.template || tl.find((t) => t.id === x.template_id)?.name || '#' + x.template_id },
                    { key: 'when', label: 'Lịch', render: when },
                    { key: 'rc', label: 'Người nhận', num: true, render: (x) => x.recipients.length },
                    { key: 'format', label: 'Định dạng' },
                    { key: 'last_run_at', label: 'Lần chạy gần nhất', render: (x) => x.last_run_at || '—' },
                    { key: 'active', label: 'Trạng thái', render: (x) => (x.active ? <Tag tone="ok">Đang chạy</Tag> : <Tag>Đã ngừng</Tag>) },
                    { key: 'act', label: '', render: (x) => (
                      <div className="toolbar">
                        <Button variant="ghost" icon="log" onClick={() => showRuns(x.id)}>Lịch sử</Button>
                        {x.active && <Button variant="ghost" icon="x" onClick={() => stop(x.id)}>Ngừng</Button>}
                      </div>
                    ) },
                  ]}
                />
              </Card>
              {runs && (
                <Card title="Lịch sử gửi">
                  <Table
                    rows={runs}
                    rowKey={(_, i) => i}
                    empty={<Empty text="Chưa chạy lần nào" icon="log" />}
                    columns={[
                      { key: 'period_key', label: 'Kỳ' },
                      { key: 'recipient', label: 'Người nhận' },
                      { key: 'status', label: 'Kết quả', render: (x) => <Tag tone={x.status === 'ok' ? 'ok' : x.status === 'skipped' ? 'warn' : 'bad'}>{x.status}</Tag> },
                      { key: 'rows', label: 'Số dòng', num: true },
                      { key: 'mail_status', label: 'Thư' },
                      { key: 'reason', label: 'Ghi chú', className: 'muted' },
                    ]}
                  />
                </Card>
              )}
            </>
          )}
        </Async>
      )}
    </Async>
  );
}

function ScheduleForm({ tpls, users, after }) {
  const [f, setF] = useState({ template_id: String(tpls[0].id), frequency: 'daily', hour: 8, weekday: 1, day: 1, format: 'csv', recipients: [] });
  const set = (o) => setF((x) => ({ ...x, ...o }));
  const [create, busy] = useAction(() => {
    const o = { template_id: Number(f.template_id), frequency: f.frequency, hour: Number(f.hour), format: f.format, recipients: f.recipients };
    if (o.frequency === 'weekly') o.weekday = Number(f.weekday);
    if (o.frequency === 'monthly') o.day = Number(f.day);
    return api('/api/adm/report-schedules', 'POST', o);
  }, { ok: 'Đã tạo lịch gửi', after });
  return (
    <form onSubmit={(e) => { e.preventDefault(); create(); }}>
      <FormGrid>
        <Field label="Mẫu báo cáo"><Select name="template_id" value={f.template_id} options={tpls.map((t) => [t.id, t.name])} onChange={(e) => set({ template_id: e.target.value })} /></Field>
        <Field label="Tần suất"><Select name="frequency" value={f.frequency} options={FREQ} onChange={(e) => set({ frequency: e.target.value })} /></Field>
        <Field label="Giờ gửi (0-23)"><input name="hour" type="number" min="0" max="23" value={f.hour} onChange={(e) => set({ hour: e.target.value })} /></Field>
        {f.frequency === 'weekly' && <Field label="Thứ"><Select name="weekday" value={f.weekday} options={WEEKDAYS.map((w, i) => [i, w])} onChange={(e) => set({ weekday: e.target.value })} /></Field>}
        {f.frequency === 'monthly' && <Field label="Ngày trong tháng (1-28)"><input name="day" type="number" min="1" max="28" value={f.day} onChange={(e) => set({ day: e.target.value })} /></Field>}
        <Field label="Định dạng"><Select name="format" value={f.format} options={[['csv', 'CSV (mở bằng Excel)'], ['pdf', 'PDF (tối đa 5.000 dòng)'], ['html', 'HTML in được']]} onChange={(e) => set({ format: e.target.value })} /></Field>
      </FormGrid>
      <fieldset><legend>Người nhận (mỗi người nhận số liệu theo phạm vi của chính họ)</legend>
        <Checks items={users.map((u) => ({ key: u.id, label: u.full_name }))} value={f.recipients} onChange={(v) => set({ recipients: v })} />
      </fieldset>
      <div className="toolbar"><Button variant="pri" type="submit" icon="plus" busy={busy}>Tạo lịch</Button></div>
    </form>
  );
}
