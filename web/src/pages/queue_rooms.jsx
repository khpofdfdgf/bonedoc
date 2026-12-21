// Phòng & thiết bị (TD-16): danh mục phòng, thiết bị đi kèm, lịch bảo trì, dịch vụ cần thiết bị riêng.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { date } from '../lib/format.js';
import { formData } from '../lib/form.js';
import { useAction, useApi } from '../lib/hooks.js';
import { Async, Button, Card, Empty, Field, FormGrid, Select, Table, Tag } from '../ui/index.js';

const KIND = { general: 'Khám tổng quát', ultrasound: 'Siêu âm', lab: 'Xét nghiệm', procedure: 'Thủ thuật', other: 'Khác' };
const MT = { planned: 'Đã lên lịch', done: 'Đã xong', cancelled: 'Đã huỷ' };

export default function QueueRooms() {
  const rooms = useApi('/api/reception/rooms');
  const equip = useApi('/api/reception/equipment');
  const maint = useApi('/api/reception/maintenance');
  const reqs = useApi('/api/reception/service-requirements');
  const [affected, setAffected] = useState([]);
  const reloadAll = () => { rooms.reload(); equip.reload(); maint.reload(); reqs.reload(); };
  // Mọi thao tác sửa: gọi API rồi tải lại cả bốn danh sách
  const [post, busy] = useAction(async (url, body, method = 'POST') => api(url, method, body), { after: reloadAll });

  const ready = [rooms, equip, maint, reqs].every((s) => s.data !== undefined);
  const err = [rooms, equip, maint, reqs].find((s) => s.error && s.data === undefined);
  const room = rooms.data || [];
  const eq = equip.data || [];

  return (
    <div data-page="queue_rooms">
      {err && <Async state={err}>{() => null}</Async>}
      {!ready && !err && <Async state={rooms}>{() => null}</Async>}
      {ready && (
        <>
          <RoomsCard rooms={room} equip={eq} post={post} busy={busy} />
          <EquipCard rooms={room} equip={eq} post={post} busy={busy} />
          <MaintCard rooms={room} equip={eq} maint={maint.data} post={post} busy={busy} affected={affected} setAffected={setAffected} reloadAll={reloadAll} />
          <ReqCard reqs={reqs.data} post={post} busy={busy} />
        </>
      )}
    </div>
  );
}

function RoomsCard({ rooms, equip, post, busy }) {
  const columns = [
    { key: 'code', label: 'Mã', render: (r) => <>{r.code} <span className="muted">({r.prefix})</span></> },
    { key: 'name', label: 'Tên' },
    { key: 'kind', label: 'Loại', render: (r) => KIND[r.kind] || r.kind },
    { key: 'capacity', label: 'Sức chứa', num: true },
    { key: 'equip', label: 'Thiết bị', render: (r) => {
      const l = equip.filter((e) => e.room === r.code);
      return l.length ? l.map((e) => <Tag key={e.id} tone={e.status === 'active' && !e.under_maintenance ? 'ok' : 'warn'}>{e.name}</Tag>) : <span className="muted">—</span>;
    } },
    { key: 'status', label: 'Trạng thái', render: (r) => (!r.active ? <Tag tone="bad">Tắt</Tag> : r.status === 'maintenance' ? <Tag tone="warn">Bảo trì</Tag> : <Tag tone="ok">Hoạt động</Tag>) },
    { key: 'act', label: '', render: (r) => (
      <span className="inline">
        <Button variant="ghost" disabled={busy} onClick={() => post('/api/reception/rooms', { code: r.code, status: r.status === 'maintenance' ? 'active' : 'maintenance' })}>
          {r.status === 'maintenance' ? 'Hoạt động lại' : 'Chuyển bảo trì'}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => post('/api/reception/rooms', { code: r.code, active: !r.active })}>{r.active ? 'Tắt' : 'Bật'}</Button>
      </span>
    ) },
  ];
  const submit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const b = formData(f);
    if (!b.name) delete b.name;
    if (await post('/api/reception/rooms', b)) f.reset();
  };
  return (
    <Card title="Phòng">
      <Table rows={rooms} rowKey="code" columns={columns} empty={<Empty text="Chưa có phòng. Phòng tự tạo khi đăng ký khám lần đầu hoặc thêm bên dưới." icon="building" />} />
      <form onSubmit={submit}>
        <FormGrid>
          <Field label="Mã phòng"><input name="code" required maxLength={30} /></Field>
          <Field label="Tên"><input name="name" maxLength={120} /></Field>
          <Field label="Loại"><Select name="kind" options={KIND} /></Field>
          <Field label="Sức chứa"><input type="number" name="capacity" min={1} max={500} defaultValue={1} /></Field>
          <div style={{ alignSelf: 'end' }}><Button variant="pri" type="submit" icon="plus" busy={busy}>Thêm/cập nhật phòng</Button></div>
        </FormGrid>
      </form>
    </Card>
  );
}

function EquipCard({ rooms, equip, post, busy }) {
  const submit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const b = formData(f);
    if (!b.room) delete b.room;
    if (await post('/api/reception/equipment', b)) f.reset();
  };
  return (
    <Card title="Thiết bị">
      <Table rows={equip} empty={<Empty text="Chưa có thiết bị" icon="settings" />} columns={[
        { key: 'code', label: 'Mã' },
        { key: 'name', label: 'Tên' },
        { key: 'type', label: 'Loại' },
        { key: 'room', label: 'Phòng', render: (e) => e.room || '—' },
        { key: 'status', label: 'Trạng thái', render: (e) => (
          <Tag tone={e.status === 'active' ? (e.under_maintenance ? 'warn' : 'ok') : 'bad'}>
            {e.under_maintenance ? 'Đang bảo trì' : e.status === 'active' ? 'Sẵn sàng' : e.status === 'maintenance' ? 'Bảo trì' : 'Ngưng dùng'}
          </Tag>
        ) },
        { key: 'act', label: '', render: (e) => (
          <Button variant="ghost" disabled={busy} onClick={() => post('/api/reception/equipment/' + e.id, { status: e.status === 'active' ? 'maintenance' : 'active' }, 'PUT')}>
            {e.status === 'active' ? 'Chuyển bảo trì' : 'Sẵn sàng lại'}
          </Button>
        ) },
      ]} />
      <form onSubmit={submit}>
        <FormGrid>
          <Field label="Mã thiết bị"><input name="code" required maxLength={30} /></Field>
          <Field label="Tên"><input name="name" required maxLength={120} /></Field>
          <Field label="Loại (vd. ultrasound, endoscope)"><input name="type" required pattern="[a-z0-9_]{2,30}" /></Field>
          <Field label="Đặt ở phòng"><Select name="room" placeholder="—" options={rooms.map((r) => [r.code, `${r.name || r.code} (${r.code})`])} /></Field>
          <div style={{ alignSelf: 'end' }}><Button variant="pri" type="submit" icon="plus" busy={busy}>Thêm thiết bị</Button></div>
        </FormGrid>
      </form>
    </Card>
  );
}

function MaintCard({ rooms, equip, maint, post, busy, affected, setAffected }) {
  const submit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const b = formData(f);
    b.from_at = b.from_at.slice(0, 16);
    b.to_at = b.to_at.slice(0, 16);
    const r = await post('/api/reception/maintenance', b);
    if (r) { f.reset(); setAffected(r.affected_appointments || []); }
  };
  return (
    <Card title="Lịch bảo trì">
      <Table rows={maint} empty={<Empty text="Chưa có lịch bảo trì" icon="calendar-clock" />} columns={[
        { key: 'target', label: 'Đối tượng', render: (m) => `${m.target_type === 'room' ? 'Phòng' : 'Thiết bị'} ${m.target}` },
        { key: 'from_at', label: 'Từ', render: (m) => date(m.from_at) },
        { key: 'to_at', label: 'Đến', render: (m) => date(m.to_at) },
        { key: 'kind', label: 'Loại', render: (m) => (m.kind === 'repair' ? 'Sửa chữa' : 'Định kỳ') },
        { key: 'reason', label: 'Lý do' },
        { key: 'status', label: 'Trạng thái', render: (m) => MT[m.status] || m.status },
        { key: 'act', label: '', render: (m) => (m.status === 'planned' ? (
          <span className="inline">
            <Button variant="ghost" disabled={busy} onClick={() => post(`/api/reception/maintenance/${m.id}/done`, {})}>Hoàn tất</Button>
            <Button iconOnly variant="danger" icon="x" title="Huỷ lịch" disabled={busy} onClick={() => post(`/api/reception/maintenance/${m.id}/cancel`, {})} />
          </span>
        ) : null) },
      ]} />
      <form onSubmit={submit}>
        <FormGrid>
          <Field label="Đối tượng"><Select name="target_type" options={{ room: 'Phòng', equipment: 'Thiết bị' }} /></Field>
          <Field label="Mã phòng/thiết bị"><input name="target" required list="rq-targets" /></Field>
          <datalist id="rq-targets">
            {rooms.map((r) => <option key={'r' + r.code} value={r.code} />)}
            {equip.map((e) => <option key={'e' + e.code} value={e.code} />)}
          </datalist>
          <Field label="Từ"><input type="datetime-local" name="from_at" required /></Field>
          <Field label="Đến"><input type="datetime-local" name="to_at" required /></Field>
          <Field label="Loại"><Select name="kind" options={{ scheduled: 'Định kỳ', repair: 'Sửa chữa' }} /></Field>
          <Field label="Lý do"><input name="reason" maxLength={300} /></Field>
          <div style={{ alignSelf: 'end' }}><Button variant="pri" type="submit" icon="calendar-plus" busy={busy}>Lên lịch bảo trì</Button></div>
        </FormGrid>
      </form>
      <p className="muted">Phòng bảo trì bị loại khỏi khung giờ trống; lịch đã đặt trùng khoảng bảo trì sẽ được liệt kê để dời.</p>
      {affected.length > 0 && (
        <p className="warn" role="status">
          {affected.length} lịch hẹn trùng khoảng bảo trì cần dời: {affected.map((a) => `${a.code} ${date(a.start_at)}`).join('; ')}
        </p>
      )}
    </Card>
  );
}

function ReqCard({ reqs, post, busy }) {
  const submit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    if (await post('/api/reception/service-requirements', formData(f))) f.reset();
  };
  return (
    <Card title="Dịch vụ cần thiết bị riêng">
      <Table rows={reqs} rowKey={(x) => `${x.service_id}-${x.equip_type}`} empty={<Empty text="Chưa gắn dịch vụ nào với thiết bị" icon="link" />} columns={[
        { key: 'service', label: 'Dịch vụ', render: (x) => x.service_name || '#' + x.service_id },
        { key: 'equip_type', label: 'Cần thiết bị loại' },
        { key: 'act', label: '', render: (x) => (
          <Button iconOnly variant="danger" icon="trash" title="Bỏ yêu cầu" disabled={busy}
            onClick={() => post(`/api/reception/service-requirements/${x.service_id}/${encodeURIComponent(x.equip_type)}`, undefined, 'DELETE')} />
        ) },
      ]} />
      <form onSubmit={submit}>
        <FormGrid>
          <Field label="Mã dịch vụ (ID trong bảng giá)"><input type="number" name="service_id" required min={1} /></Field>
          <Field label="Loại thiết bị"><input name="equip_type" required pattern="[a-z0-9_]{2,30}" placeholder="ultrasound" /></Field>
          <div style={{ alignSelf: 'end' }}><Button variant="pri" type="submit" icon="link" busy={busy}>Gắn dịch vụ</Button></div>
        </FormGrid>
      </form>
    </Card>
  );
}
