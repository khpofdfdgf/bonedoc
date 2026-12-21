// Kết quả trên app bệnh nhân: nhân viên xem trạng thái hiện kết quả với bệnh nhân, giữ lại hoặc cho hiện.
// Kết quả nguy kịch (khi bật giữ lại) chỉ hiện sau khi BÁC SĨ bấm "Đã báo bệnh nhân, cho hiện".
import { useState } from 'react';
import { api } from '../lib/api.js';
import { useApi, useAction } from '../lib/hooks.js';
import { useSession } from '../lib/session.js';
import { date, dmy, qs } from '../lib/format.js';
import { Async, Button, Card, Select, Table, Tag, Field, Muted, confirmBox, promptBox } from '../ui/index.js';

const TONE = { visible: 'ok', delay: 'warn', held: 'bad', critical_wait: 'bad', wait_manual: 'warn', pending: undefined };
const KIND = { lab: 'Xét nghiệm', imaging: 'CĐHA', ext_lab: 'XN gửi ngoài', ext_imaging: 'CĐHA đối tác' };

export default function PaResults() {
  const { hasRole } = useSession();
  const [f, setF] = useState({ status: '', q: '', days: '30' });
  const [q, setQ] = useState('');
  const list = useApi('/api/pa-records/results' + qs({ status: f.status, q: f.q, days: f.days }));
  const isDoctor = hasRole('doctor');
  const act = (it, verb, body) => api(`/api/pa-records/results/${it.kind}/${it.id}/${verb}`, 'POST', body);
  const [hold, holding] = useAction(async (it) => {
    const reason = await promptBox(`Lý do giữ lại kết quả "${it.title}" của ${it.patient_name}?`, { required: true, placeholder: 'Ví dụ: kiểm tra lại mẫu, chờ báo trực tiếp' });
    if (reason == null) return undefined;
    return act(it, 'hold', { reason });
  }, { ok: 'Đã giữ lại, bệnh nhân chưa thấy kết quả này', after: list.reload });
  const [release, releasing] = useAction(async (it) => {
    if (!(await confirmBox(`Xác nhận bạn đã báo cho ${it.patient_name} về kết quả "${it.title}" và cho phép hiện trên app?`, { okText: 'Đã báo, cho hiện' }))) return undefined;
    return act(it, 'release', {});
  }, { ok: 'Đã cho hiện kết quả trên app', after: list.reload });
  const [publish, publishing] = useAction(async (it) => act(it, 'publish', {}), { ok: 'Đã phát hành kết quả', after: list.reload });
  const busy = holding || releasing || publishing;

  const columns = [
    { key: 'approved_at', label: 'Duyệt lúc', render: (r) => (r.approved_at ? date(r.approved_at) : '—') },
    { key: 'patient', label: 'Bệnh nhân', render: (r) => <><b>{r.patient_name}</b><br /><Muted>{r.patient_code}</Muted></> },
    { key: 'title', label: 'Kết quả', render: (r) => <>{r.title}<br /><Muted>{KIND[r.kind] || r.kind}{r.visit_code ? ' · ' + r.visit_code : ''}</Muted></> },
    { key: 'state', label: 'Trạng thái', render: (r) => (
      <>
        <Tag tone={TONE[r.state]}>{r.state_label}</Tag>
        {r.critical ? <> <Tag tone="bad">Nguy kịch</Tag></> : null}
        {r.state === 'delay' && r.visible_at ? <><br /><Muted>Hiện lúc {date(r.visible_at)}</Muted></> : null}
        {r.publication?.status === 'held' ? <><br /><Muted>Giữ bởi {r.publication.by_name}: {r.publication.reason}</Muted></> : null}
        {r.publication?.status === 'released' ? <><br /><Muted>Bác sĩ {r.publication.by_name} cho hiện</Muted></> : null}
      </>
    ) },
    { key: 'app', label: 'App', render: (r) => (r.has_app ? <Tag tone="ok">Có app</Tag> : <Muted>Chưa liên kết</Muted>) },
    { key: 'notified_at', label: 'Đã báo', render: (r) => (r.notified_at ? dmy(r.notified_at) : '—') },
    { key: 'act', label: '', render: (r) => (
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        {r.state !== 'held' && r.state !== 'pending' ? <Button disabled={busy} icon="lock" onClick={() => hold(r)}>Giữ</Button> : null}
        {r.state === 'critical_wait' || (r.state === 'held' && isDoctor) ? (isDoctor ? <Button variant="pri" disabled={busy} icon="check" onClick={() => release(r)}>Đã báo bệnh nhân, cho hiện</Button> : <Muted>Chờ bác sĩ</Muted>) : null}
        {['delay', 'wait_manual'].includes(r.state) || (r.state === 'held' && !r.critical) ? <Button variant="pri" disabled={busy} icon="eye" onClick={() => publish(r)}>{r.state === 'held' ? 'Bỏ giữ, cho hiện' : 'Cho hiện'}</Button> : null}
      </div>
    ) },
  ];

  return (
    <>
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setF((o) => ({ ...o, q })); }}>
        <Field label="Trạng thái">
          <Select value={f.status} onChange={(e) => setF((o) => ({ ...o, status: e.target.value }))} placeholder="Tất cả"
            options={[['visible', 'Đã hiện'], ['delay', 'Chờ đủ giờ'], ['held', 'Đang giữ'], ['critical_wait', 'Nguy kịch chờ báo'], ['wait_manual', 'Chờ phát hành'], ['pending', 'Chưa duyệt']]} />
        </Field>
        <Field label="Thời gian">
          <Select value={f.days} onChange={(e) => setF((o) => ({ ...o, days: e.target.value }))} options={[['7', '7 ngày'], ['30', '30 ngày'], ['90', '90 ngày']]} />
        </Field>
        <Field label="Tìm"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tên, mã bệnh nhân, dịch vụ" /></Field>
        <Button variant="pri" type="submit" icon="search">Lọc</Button>
      </form>
      <Async state={list}>
        {(d) => (
          <Card title="Kết quả gần đây" icon="file-medical">
            <p><Muted>Chính sách hiện tại: {d.policy.mode === 'manual' ? 'nhân viên phát hành từng kết quả' : `kết quả đã duyệt tự hiện${d.policy.delay ? ` sau ${d.policy.delay} giờ` : ''}`}
              {d.policy.hold ? '; kết quả nguy kịch chỉ hiện sau khi bác sĩ báo bệnh nhân và bấm cho hiện' : ''}. Đổi ở mục Cài đặt app bệnh nhân.</Muted></p>
            <Table columns={columns} rows={d.items} rowKey={(r) => r.kind + r.id} empty="Chưa có kết quả trong khoảng thời gian này" />
          </Card>
        )}
      </Async>
    </>
  );
}
