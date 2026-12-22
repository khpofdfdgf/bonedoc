// Cấu hình giao thuốc: số lần giao lại, mã nhận hàng, ngưỡng miễn phí, bảng phí theo khu vực / khoảng cách.
// Quyền xem: delivery.dispatch hoặc delivery.config; sửa chỉ khi có delivery.config (máy chủ chặn thật).
import { useState } from 'react';
import { api, ApiError } from '../lib/api.js';
import { formData } from '../lib/form.js';
import { useAction, useApi } from '../lib/hooks.js';
import { date, money } from '../lib/format.js';
import { Async, Button, Card, Field, FormGrid, Select, Table, Tag } from '../ui/index.js';

const FIELDS = [
  ['max_attempts', 'Số lần giao tối đa (kể cả lần đầu)'], ['otp_max_wrong', 'Số lần nhập sai mã nhận hàng trước khi khóa'], ['otp_ttl_minutes', 'Hạn dùng mã nhận hàng (phút)'],
  ['otp_max_sends', 'Số lần người giao được gửi lại mã'], ['overdue_hours', 'Quá hạn sau (giờ kể từ lúc đóng gói)'], ['free_over', 'Miễn phí giao khi đơn từ (₫, 0 = không miễn)'],
  ['default_fee', 'Phí mặc định khi không có dòng khớp (₫)'], ['photo_retention_days', 'Lưu ảnh xác nhận (ngày, từ 30 đến 365)'], ['require_signature', 'Bắt buộc chữ ký người nhận (1 = có)'],
  ['capture_gps', 'Lấy vị trí một lần lúc xác nhận giao (1 = bật, mặc định tắt)'],
  ['cold_max_hours', 'Hàng lạnh: thời gian vận chuyển tối đa (giờ, từ 1 đến 72; mặc định 4)'],
  ['prescription_valid_days', 'Đơn thuốc: số ngày còn hiệu lực để giao, tính từ ngày kê (chờ xác nhận pháp lý)'],
  ['require_signed_rx', 'Chỉ giao đơn thuốc đã được bác sĩ ký (1 = bật, mặc định bật)'],
];

// Cận khớp máy chủ (modules/delivery/lib.js BOUNDS); máy chủ vẫn là nơi chặn thật.
const LIMITS = { max_attempts: [1, 10], otp_max_wrong: [1, 10], otp_ttl_minutes: [1, 1440], otp_max_sends: [1, 10], overdue_hours: [1, 720], default_fee: [0, 1e7], photo_retention_days: [30, 365], cold_max_hours: [1, 72], capture_gps: [0, 1], require_signature: [0, 1], require_signed_rx: [0, 1] };

export default function DlConfig() {
  const st = useApi('/api/delivery/config');
  return <div data-page="dl_config"><Async state={st}>{(r) => <Body r={r} reload={st.reload} />}</Async></div>;
}

function Body({ r, reload }) {
  const c = r.config;
  const [save, saving] = useAction(async (e) => {
    const o = formData(e.currentTarget);
    const body = {};
    for (const [k] of FIELDS) body[k] = Number(o[k]);
    setBad(null);
    try { return await api('/api/delivery/config', 'PUT', body); } catch (err) {
      if (err instanceof ApiError && err.data?.field) setBad({ field: err.data.field, msg: err.message });   // báo ngay dưới ô sai
      throw err;
    }
  }, { ok: 'Đã lưu cấu hình', after: reload });
  const [bad, setBad] = useState(null);
  const [add, adding] = useAction(async (o) => api('/api/delivery/fees', 'POST', o.kind === 'region'
    ? { kind: 'region', region_id: Number(o.region_id), fee: o.fee ?? 0, note: o.note }
    : { kind: 'distance', km_from: o.km_from ?? 0, km_to: o.km_to, fee: o.fee ?? 0, note: o.note }), { ok: 'Đã thêm', after: reload });
  const [toggle] = useAction((f) => api('/api/delivery/fees/' + f.id, 'PUT', { active: !f.active }), { after: reload });
  const [kind, setKind] = useState('region');
  const columns = [
    { key: 'kind', label: 'Loại', render: (f) => (f.kind === 'region' ? 'Khu vực' : 'Khoảng cách') },
    { key: 'scope', label: 'Phạm vi', render: (f) => (f.kind === 'region' ? (f.region_name || f.region_id) : `${f.km_from} km đến ${f.km_to == null ? 'không giới hạn' : f.km_to + ' km'}`) },
    { key: 'fee', label: 'Phí', num: true, render: (f) => money(f.fee) },
    { key: 'note', label: 'Ghi chú' },
    { key: 'active', label: 'Trạng thái', render: (f) => (f.active ? <Tag tone="ok">Đang dùng</Tag> : <Tag>Tắt</Tag>) },
    { key: 'act', label: '', render: (f) => <Button onClick={() => toggle(f)}>{f.active ? 'Tắt' : 'Bật'}</Button> },
  ];
  return (
    <>
      <Card title="Cấu hình">
        <form onSubmit={(e) => { e.preventDefault(); save(e); }}>
          <FormGrid>
            {FIELDS.map(([k, l]) => <Field key={k} label={l} error={bad?.field === k ? bad.msg : undefined}><input name={k} type="number" min={LIMITS[k]?.[0] ?? 0} max={LIMITS[k]?.[1]} defaultValue={c[k]} aria-invalid={bad?.field === k || undefined} /></Field>)}
          </FormGrid>
          <div className="toolbar" style={{ marginTop: 10 }}>
            <Button variant="pri" type="submit" icon="save" busy={saving}>Lưu cấu hình</Button>
            <span className="muted">
              Phiếu giao (không kèm ảnh) được giữ {r.records_retention_years} năm. Ảnh có cờ giữ do khiếu nại không tự xóa.
              {r.mock
                ? 'Tin nhắn mã nhận hàng đang ở chế độ thử (mô phỏng): chưa gửi thật. Gửi thật cần quản trị hệ thống cấu hình cổng SMS.'
                : 'Mã nhận hàng được gửi thật qua cổng SMS dùng chung của hệ thống.'}
            </span>
          </div>
        </form>
      </Card>
      <Card title="Bảng phí giao">
        <form onSubmit={(e) => { e.preventDefault(); add(formData(e.currentTarget)); }}>
          <FormGrid>
            <Field label="Loại">
              <Select name="kind" value={kind} onChange={(e) => setKind(e.target.value)} options={[['region', 'Theo khu vực'], ['distance', 'Theo khoảng cách']]} />
            </Field>
            <Field label="Khu vực"><Select name="region_id" options={r.regions.map((g) => [g.id, g.name])} /></Field>
            <Field label="Từ km"><input name="km_from" type="number" step="0.1" min="0" defaultValue="0" /></Field>
            <Field label="Đến km (trống = không giới hạn)"><input name="km_to" type="number" step="0.1" min="0" /></Field>
            <Field label="Phí (₫)"><input name="fee" type="number" min="0" step="1000" defaultValue="0" /></Field>
            <Field label="Ghi chú"><input name="note" /></Field>
          </FormGrid>
          <div className="toolbar" style={{ marginTop: 8 }}><Button type="submit" icon="plus" busy={adding}>Thêm dòng phí</Button></div>
        </form>
        <Table rows={r.fees} columns={columns} empty="Chưa có dòng phí. Đơn dùng phí mặc định." emptyIcon="banknote" />
      </Card>
      {r.mock && r.test_outbox && <TestOutbox />}
    </>
  );
}

// Chạy thử: tin mã nhận hàng mô phỏng gần nhất (máy chủ không gửi thật). Dùng để lấy mã khi thử giao hàng. Không có khi chạy thật.
function TestOutbox() {
  const ob = useApi('/api/delivery/mock-outbox');
  const columns = [
    { key: 'at', label: 'Lúc', render: (m) => date(m.at) },
    { key: 'to_masked', label: 'Số nhận' },
    { key: 'delivery_id', label: 'Đơn', render: (m) => (m.delivery_id ? '#' + m.delivery_id : '') },
    { key: 'text', label: 'Nội dung (có mã nhận hàng)' },
  ];
  return (
    <Card title="Tin nhắn thử (chưa gửi thật)" icon="message">
      <p className="muted">Chỉ hiện khi chạy thử. Người nhận đọc mã này cho người giao để xác nhận đã nhận hàng.</p>
      <div className="toolbar" style={{ marginBottom: 8 }}><Button icon="refresh" onClick={ob.reload}>Tải lại</Button></div>
      <Async state={ob}>{(rows) => <Table rows={rows || []} columns={columns} empty="Chưa có tin nhắn thử. Người giao bấm Nhận hàng thì mã được gửi." emptyIcon="message" />}</Async>
    </Card>
  );
}
