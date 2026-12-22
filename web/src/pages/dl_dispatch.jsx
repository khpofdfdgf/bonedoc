// Điều phối giao thuốc: bảng đơn theo trạng thái, gán người giao / đối tác vận chuyển, theo dõi, đơn quá hạn, giao lại, hoàn kho, báo cáo.
// Quyền: perm:delivery.dispatch (dược sĩ, quản lý). Xem ảnh xác nhận cần thêm perm:delivery.proof_view (máy chủ trả can.view_proof).
import { useState } from 'react';
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { date, money, qs } from '../lib/format.js';
import { Async, Button, Card, Empty, Field, FormGrid, Icon, Select, Stat, Stats, Table, Tag, Toolbar, promptBox, toast } from '../ui/index.js';
import { DlTag, REASONS, Timeline, useProofViewer } from './delivery/common.jsx';

const FILTERS = [['', 'Tất cả'], ['packed', 'Chờ gán'], ['assigned', 'Đã gán'], ['in_transit', 'Đang giao'], ['failed', 'Thất bại'], ['delivered', 'Đã giao'], ['returned', 'Đã hoàn kho'], ['cancelled', 'Đã hủy']];

export default function DlDispatch() {
  const [flt, setFlt] = useState({ status: '', q: '', overdue: false });
  const [text, setText] = useState('');
  const [sel, setSel] = useState(null);
  const [showReport, setShowReport] = useState(false);
  const stats = useApi('/api/delivery/stats');
  const rows = useApi('/api/delivery/list' + qs({ status: flt.status, q: flt.q, overdue: flt.overdue }));
  const refresh = () => { stats.reload(); rows.reload(); };
  const n = (k) => stats.data?.by_status[k] || 0;
  const columns = [
    { key: 'code', label: 'Mã', render: (x) => <><b>{x.code}</b>{x.requires_cold && <> <Tag>Lạnh</Tag></>}</> },
    { key: 'who', label: 'Người nhận / địa chỉ', render: (x) => <>{x.recipient_name || ''} <span className="muted">{x.recipient_phone || ''}</span><br /><span className="muted">{x.address || ''}</span></> },
    { key: 'status', label: 'Trạng thái', render: (x) => <><DlTag status={x.status} />{x.overdue && <> <Tag tone="bad">Quá hạn</Tag></>}{x.cold?.alerts?.length > 0 && <> <Tag tone="bad">Cảnh báo lạnh</Tag></>}</> },
    { key: 'shipper', label: 'Người giao', render: (x) => x.shipper_name || (x.carrier_partner_id ? 'Đối tác #' + x.carrier_partner_id : '—') },
    { key: 'cod', label: 'Thu hộ', num: true, render: (x) => (x.cod_amount ? money(x.cod_amount) : '') },
    { key: 'fee', label: 'Phí', num: true, render: (x) => money(x.fee) },
    { key: 'att', label: 'Lần', render: (x) => `${x.attempts}/${x.max_attempts}` },
    { key: 'sch', label: 'Hẹn', render: (x) => date(x.scheduled_at) },
  ];
  return (
    <div data-page="dl_dispatch">
      {stats.data && (
        <Stats>
          <Stat label="Chờ gán" value={n('packed')} />
          <Stat label="Đang giao" value={n('in_transit') + n('assigned')} />
          <Stat label="Quá hạn" value={<span style={stats.data.overdue ? { color: 'var(--bad)' } : undefined}>{stats.data.overdue}</span>} />
          <Stat label="Thất bại chờ xử lý" value={n('failed')} />
          <Stat label="Giao hôm nay" value={stats.data.delivered_today} />
          <Stat label="Giữ lạnh đang giao" value={stats.data.cold_active} />
          <Stat label="Cảnh báo hàng lạnh" value={<span style={stats.data.cold_alerts ? { color: 'var(--bad)' } : undefined}>{stats.data.cold_alerts || 0}</span>} />
        </Stats>
      )}
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setFlt((f) => ({ ...f, q: text.trim() })); }}>
        <select aria-label="Lọc trạng thái" value={flt.status} onChange={(e) => setFlt((f) => ({ ...f, status: e.target.value }))}>
          {FILTERS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <input placeholder="Tìm mã, tên, địa chỉ, SĐT" value={text} onChange={(e) => setText(e.target.value)} style={{ minWidth: 220 }} />
        <label className="inline"><input type="checkbox" checked={flt.overdue} onChange={(e) => setFlt((f) => ({ ...f, overdue: e.target.checked }))} /> Chỉ đơn quá hạn</label>
        <span className="grow" />
        <Button variant="ghost" icon="chart" onClick={() => setShowReport((v) => !v)}>Báo cáo</Button>
        <Button icon="refresh" onClick={refresh}>Làm mới</Button>
      </form>
      {sel && <Detail key={sel} id={sel} onClose={() => setSel(null)} onChanged={refresh} />}
      <Async state={rows}>
        {(data) => (
          <Card>
            <Table rows={data} columns={columns} onRowClick={(x) => setSel(x.id)} rowClass={(x) => (x.id === sel ? 'sel' : '')}
              empty={<Empty text="Không có đơn giao nào" icon="truck" />} />
          </Card>
        )}
      </Async>
      {showReport && <Report />}
    </div>
  );
}

function Detail({ id, onClose, onChanged }) {
  const st = useApi('/api/delivery/' + id);
  const [openProof, viewer] = useProofViewer();
  return (
    <>
      <Async state={st}>
        {(r) => <DetailBody r={r} id={id} onClose={onClose} reload={() => { st.reload(); onChanged(); }} openProof={openProof} />}
      </Async>
      {viewer}
    </>
  );
}

function DetailBody({ r, id, onClose, reload, openProof }) {
  const d = r.delivery;
  const st = d.status;
  const canAssign = ['packed', 'assigned'].includes(st) || (st === 'failed' && d.attempts < d.max_attempts);
  const needLists = ['packed', 'assigned', 'failed'].includes(st);
  const shippers = useApi(needLists ? '/api/delivery/shippers?branch_id=' + d.branch_id : null);
  const carriers = useApi(needLists ? '/api/delivery/carriers' : null);
  const [u, setU] = useState(d.assigned_to ? String(d.assigned_to) : '');
  const [c, setC] = useState(d.carrier_partner_id ? String(d.carrier_partner_id) : '');
  const [sch, setSch] = useState((d.scheduled_at || '').slice(0, 16));
  const [cn, setCn] = useState(d.courier_note || '');
  const [run, busy] = useAction(async (url, body, msg) => { await api(url, 'POST', body); toast(msg); }, { after: reload });

  const assign = () => run(`/api/delivery/${id}/${st === 'failed' ? 'redeliver' : 'assign'}`,
    { user_id: u ? Number(u) : undefined, carrier_partner_id: c ? Number(c) : undefined, scheduled_at: sch || undefined, courier_note: cn.trim() }, 'Đã gán');
  const askRun = (label, path, msg, field = 'reason') => async () => {
    const why = await promptBox(label, { required: true });
    if (why) run(`/api/delivery/${id}/${path}`, { [field]: why }, msg);
  };
  const requote = async () => {
    const km = await promptBox('Khoảng cách (km), để trống nếu tính theo khu vực', { type: 'number' });
    if (km === null) return;
    const val = await promptBox('Giá trị đơn (₫) để xét miễn phí', { value: '0', type: 'number' });
    if (val === null) return;
    run(`/api/delivery/${id}/requote`, { distance_km: km === '' ? undefined : Number(km), order_value: Number(val) || 0 }, 'Đã tính lại phí');
  };
  const shipperName = r.shipper_name || (d.carrier_partner_id ? 'Đối tác #' + d.carrier_partner_id : '—');

  return (
    <Card>
      <Toolbar>
        <h3 style={{ margin: 0 }}>{d.code}</h3><DlTag status={st} />
        {d.overdue && <Tag tone="bad">Quá hạn</Tag>}{d.requires_cold && <Tag>Giữ lạnh</Tag>}
        <span className="grow" />
        <Button variant="ghost" iconOnly icon="x" title="Đóng" onClick={onClose} />
      </Toolbar>
      <div className="grid">
        <div>
          <b>{d.recipient_name || ''}</b> · {d.recipient_phone || ''}<br />{d.address || ''}<br /><span className="muted">{d.note || ''}</span><br />
          Thu hộ: <b>{money(d.cod_amount)}</b> · Phí giao: {money(d.fee)} · Lần giao {d.attempts}/{d.max_attempts}<br />
          Người giao: {shipperName}
          {r.otp && (
            <><br />Mã nhận hàng: gửi {r.otp.sends} lần tới {r.otp.to_masked}, sai {r.otp.wrong} lần {r.otp.locked ? <Tag tone="bad">Đã khóa</Tag> : null}</>
          )}
        </div>
        <div>
          <b>Thuốc trong đơn</b>
          {r.items?.length ? (
            <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
              {r.items.map((i, k) => (
                <li key={k}>{i.name} × {i.quantity} {i.unit || ''}{['narcotic', 'psychotropic', 'precursor'].includes(i.control_class) && <> <Tag tone="bad">KSĐB</Tag></>}</li>
              ))}
            </ul>
          ) : <div className="muted">Không có danh sách thuốc (đơn không từ đơn kê)</div>}
        </div>
      </div>
      {r.blocks.map((b, i) => <div key={'b' + i} className="card warn" style={{ marginTop: 10 }}>{b.message}</div>)}
      {r.warnings.map((w, i) => <div key={'w' + i} className="card" style={{ marginTop: 10, background: 'var(--brand-soft)' }}><Icon name="alert-triangle" size={16} /> {w.message}</div>)}
      {d.cold && (
        <div className="card" style={{ marginTop: 10 }} data-dl="cold">
          <b>Hàng lạnh {d.cold.min}-{d.cold.max} °C</b> (vận chuyển tối đa {d.cold.max_hours} giờ).{' '}
          Nhiệt độ lúc nhận: {d.cold.temp_pickup != null ? `${d.cold.temp_pickup} °C` : 'chưa ghi'}
          {d.cold.temp_pickup_reason ? ` (${d.cold.temp_pickup_reason})` : ''}. Lúc giao: {d.cold.temp_deliver != null ? `${d.cold.temp_deliver} °C` : 'chưa ghi'}
          {d.cold.temp_deliver_reason ? ` (${d.cold.temp_deliver_reason})` : ''}.
        </div>
      )}
      {(r.cold_alerts || []).map((a, i) => <div key={'c' + i} className="card warn" style={{ marginTop: 10 }} data-dl="cold-alert"><Icon name="alert-triangle" size={16} /> {a.message}{a.reason ? `. Lý do người giao ghi: ${a.reason}` : ''}</div>)}
      {canAssign && (
        <FormGrid style={{ marginTop: 12 }}>
          <Field label="Người giao">
            <Select value={u} onChange={(e) => setU(e.target.value)} placeholder="— chọn —" options={(shippers.data || []).map((x) => [x.id, `${x.full_name} (${x.open} đơn)`])} />
          </Field>
          <Field label="Hoặc đối tác vận chuyển">
            <Select value={c} onChange={(e) => setC(e.target.value)} placeholder="— không —" options={(carriers.data || []).map((x) => [x.partner_id, x.name])} />
          </Field>
          <Field label="Hẹn giao"><input type="datetime-local" value={sch} onChange={(e) => setSch(e.target.value)} /></Field>
          <Field label="Ghi chú cho người giao"><input value={cn} maxLength={200} onChange={(e) => setCn(e.target.value)} placeholder="Ghi chú cho người giao. Không ghi bệnh, tên thuốc." /></Field>
        </FormGrid>
      )}
      <Toolbar style={{ marginTop: 10 }}>
        {canAssign && <Button variant="pri" icon="user-check" disabled={busy} onClick={assign}>{st === 'failed' ? 'Cho giao lại' : st === 'assigned' ? 'Đổi người giao' : 'Gán giao'}</Button>}
        {st === 'in_transit' && <Button icon="refresh" disabled={busy} title="Chờ tối thiểu 60 giây giữa hai lần gửi, tối đa 10 lần mỗi đơn; nhập sai tối đa 10 lần mỗi lượt giao" onClick={() => run(`/api/delivery/${id}/otp`, {}, 'Đã gửi mã mới')}>Gửi mã nhận hàng mới / mở khóa</Button>}
        {st === 'failed' && <Button variant="danger" icon="package" disabled={busy} onClick={askRun('Lý do hoàn về kho', 'return', 'Đã hoàn về kho')}>Hoàn về kho</Button>}
        {['packed', 'assigned'].includes(st) && (
          <>
            <Button variant="ghost" icon="banknote" disabled={busy} onClick={requote}>Tính lại phí</Button>
            <Button variant="danger" icon="x" disabled={busy} onClick={askRun('Lý do hủy đơn', 'cancel', 'Đã hủy')}>Hủy đơn</Button>
          </>
        )}
      </Toolbar>
      <h3 style={{ marginTop: 14 }}>Dòng thời gian</h3>
      <Timeline events={r.events} />
      {r.proofs.length > 0 && (
        <>
          <h3 style={{ marginTop: 14 }}>Bằng chứng giao</h3>
          <Table rows={r.proofs} columns={[
            { key: 'kind', label: 'Loại', render: (p) => (p.kind === 'delivered' ? <Tag tone="ok">Đã giao</Tag> : <Tag tone="bad">Thất bại</Tag>) },
            { key: 'at', label: 'Thời điểm', render: (p) => date(p.at) },
            { key: 'who', label: 'Người nhận / lý do', render: (p) => `${p.recipient_name || ''} ${p.relation || ''} ${REASONS[p.reason] || p.reason || ''}` },
            {
              key: 'act', label: '',
              render: (p) => (p.has_photo && r.can.view_proof
                ? <Button icon="eye" onClick={() => openProof(id, p.id)}>Xem ảnh</Button>
                : p.purged_at ? <span className="muted">Đã tự xóa</span> : null),
            },
          ]} />
        </>
      )}
    </Card>
  );
}

function Report() {
  const st = useApi('/api/delivery/report');
  return (
    <Async state={st}>
      {(r) => (
        <Card title={`Báo cáo ${r.from} đến ${r.to}`}>
          <Stats>
            <Stat label="Tổng đơn" value={r.total} />
            <Stat label="Tỷ lệ giao thành công" value={r.success_rate == null ? '—' : r.success_rate + '%'} />
            <Stat label="Thời gian giao TB" value={r.avg_minutes == null ? '—' : r.avg_minutes + ' phút'} />
            <Stat label="Thu hộ" value={money(r.cod_collected)} />
          </Stats>
          <Table rows={r.per_shipper} rowKey="name" columns={[
            { key: 'name', label: 'Người giao / đối tác' },
            { key: 'delivered', label: 'Đã giao', num: true },
            { key: 'failed', label: 'Thất bại', num: true },
            { key: 'returned', label: 'Hoàn kho', num: true },
            { key: 'cod', label: 'Thu hộ', num: true, render: (s) => money(s.cod) },
          ]} empty="Chưa có số liệu" />
        </Card>
      )}
    </Async>
  );
}
