// Tab "Giao hàng, khiếu nại, tích hợp": phụ cấp giao hàng, duyệt hai cấp, khiếu nại phiếu lương, hàng đợi tích hợp.
import { api } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { useApi } from '../../lib/hooks.js';
import { money } from '../../lib/format.js';
import { Async, Button, Card, Field, FormGrid, Muted, Table, Tag, Toolbar, promptBox } from '../../ui/index.js';
import { useDo } from './common.jsx';

const CSTATUS = { resolved: 'ok', rejected: 'bad' };
const OSTATUS = { sent: 'ok', pending: 'warn' };

export default function PayExt({ canLock }) {
  const rates = useApi('/api/hr/ship-rates');
  const cfg = useApi('/api/hr/payroll/settings');
  const comps = useApi('/api/hr/payslip-complaints');
  const box = useApi('/api/hr/outbox');
  const [run, busy] = useDo(() => { rates.reload(); cfg.reload(); comps.reload(); box.reload(); });

  const addRate = async (e) => {
    e.preventDefault();
    const f = e.currentTarget, b = formData(f);
    if (await run(() => api('/api/hr/ship-rates', 'POST', b), 'Đã thêm mức phụ cấp')) f.reset();
  };
  const respond = async (c) => {
    const response = await promptBox('Phản hồi cho nhân viên:', { required: true, multiline: true });
    if (response) run(() => api(`/api/hr/payslip-complaints/${c.id}/respond`, 'POST', { status: 'resolved', response }), 'Đã phản hồi');
  };

  return (
    <>
      <Card title="Phụ cấp giao hàng (theo đơn giao thành công trong kỳ)" icon="truck">
        <Async state={rates}>
          {(r) => (
            <>
              <Muted>Mức hiện tại: <b>{money(r.current?.per_order || 0)}</b> mỗi đơn. Hiện trên phiếu lương của nhân viên giao hàng.</Muted>
              <Table
                rows={r.rates}
                empty="Chưa cấu hình mức phụ cấp"
                columns={[
                  { key: 'effective_from', label: 'Hiệu lực từ' },
                  { key: 'per_order', label: 'Mức/đơn', num: true, render: (x) => money(x.per_order) },
                  { key: 'note', label: 'Ghi chú' },
                ]}
              />
            </>
          )}
        </Async>
        <form onSubmit={addRate}>
          <FormGrid>
            <Field label="Mức mỗi đơn (VND)"><input name="per_order" type="number" min="0" required /></Field>
            <Field label="Hiệu lực từ"><input name="effective_from" type="date" required /></Field>
            <Field label="Ghi chú"><input name="note" /></Field>
            <div><Button variant="pri" type="submit" icon="plus" busy={busy}>Thêm mức</Button></div>
          </FormGrid>
        </form>
      </Card>

      <Card title="Duyệt kỳ lương hai cấp" icon="shield">
        <Muted>Kế toán duyệt cấp 1, người khác (không phải người lập) chốt. Phòng khám nhỏ chỉ có một kế toán có thể tắt.</Muted>
        {cfg.data && (
          <label>
            <input type="checkbox" id="two-level" checked={!!cfg.data.two_level} disabled={!canLock || busy}
              onChange={(e) => run(() => api('/api/hr/payroll/settings', 'PUT', { two_level: e.target.checked }), 'Đã lưu cấu hình')} /> Bắt buộc duyệt hai cấp
          </label>
        )}
        {!canLock && <Muted>Chỉ người có quyền chốt kỳ lương mới đổi được cấu hình này.</Muted>}
      </Card>

      <Card title="Khiếu nại phiếu lương" icon="message">
        <Async state={comps}>
          {(list) => (
            <Table
              rows={list}
              empty="Chưa có khiếu nại"
              columns={[
                { key: 'full_name', label: 'Nhân viên' }, { key: 'month', label: 'Kỳ' }, { key: 'content', label: 'Nội dung' },
                { key: 'status', label: 'Trạng thái', render: (c) => <Tag tone={CSTATUS[c.status] || 'warn'}>{c.status}</Tag> },
                { key: 'act', label: '', render: (c) => (['open', 'reviewing'].includes(c.status) ? <Button variant="ghost" onClick={() => respond(c)}>Phản hồi</Button> : (c.response || '')) },
              ]}
            />
          )}
        </Async>
      </Card>

      <Card title="Hàng đợi tích hợp (hạch toán, trạng thái nhân viên)" icon="refresh">
        <Toolbar><Button variant="ghost" icon="refresh" busy={busy} onClick={() => run(() => api('/api/hr/outbox/run', 'POST', {}), (r) => `Đã gửi ${r.sent}, lỗi ${r.failed}`)}>Gửi lại các mục lỗi</Button></Toolbar>
        <Async state={box}>
          {(list) => (
            <Table
              rows={list}
              empty="Hàng đợi trống"
              columns={[
                { key: 'kind', label: 'Loại' }, { key: 'ref', label: 'Tham chiếu' },
                { key: 'status', label: 'Trạng thái', render: (x) => <Tag tone={OSTATUS[x.status] || 'bad'}>{x.status}</Tag> },
                { key: 'attempts', label: 'Lần thử', num: true }, { key: 'last_error', label: 'Lỗi' },
              ]}
            />
          )}
        </Async>
      </Card>
    </>
  );
}
