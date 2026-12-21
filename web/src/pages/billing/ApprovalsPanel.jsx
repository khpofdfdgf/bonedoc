// Phê duyệt và hoàn tiền: gửi yêu cầu duyệt, quản lý duyệt/từ chối, chi tiền hoàn.
import { useState } from 'react';
import { useAction, useApi } from '../../lib/hooks.js';
import { formData } from '../../lib/form.js';
import { money } from '../../lib/format.js';
import { useSession } from '../../lib/session.js';
import { Async, Button, Empty, ErrorBox, Icon, Select, Table, toast } from '../../ui/index.js';
import { fin } from './common.js';

const TYPES = { discount: 'Giảm giá', expense: 'Chi vượt hạn mức', waive: 'Miễn nợ', refund_advance: 'Hoàn tạm ứng', adjust: 'Điều chỉnh ca' };

export default function ApprovalsPanel({ refreshKey }) {
  const { hasRole } = useSession();
  const isMgr = hasRole('manager');
  const ap = useApi('/api/finance/approvals?status=pending#' + refreshKey);
  const rf = useApi('/api/finance/refunds#' + refreshKey);
  const reload = () => { ap.reload(); rf.reload(); };
  const open = (rf.data || []).filter((f) => !['paid', 'rejected'].includes(f.status));
  const pending = (ap.data || []).length + open.length;
  const [ask, asking] = useAction(async (e) => {
    const r = await fin('/approvals', 'POST', formData(e.currentTarget));
    toast('Mã phê duyệt #' + r.id);
  }, { after: reload });
  const [actAp] = useAction(async (id, act) => { await fin(`/approvals/${id}/${act}`, 'POST', {}); }, { after: reload });
  const [actRf] = useAction(async (id, act) => { await fin(`/refunds/${id}/${act}`, 'POST', {}); }, { ok: 'Xong', after: reload });
  const [form, setForm] = useState(0);

  return (
    <details className="card">
      <summary><Icon name="shield" size={16} /> Phê duyệt và hoàn tiền {pending > 0 && <span className="badge warn">{pending} chờ xử lý</span>}</summary>
      <form key={form} className="toolbar" onSubmit={async (e) => { e.preventDefault(); if (await ask(e) !== undefined) setForm((n) => n + 1); }}>
        <Select name="type" options={TYPES} aria-label="Loại" />
        <input type="number" name="amount" placeholder="Số tiền" required />
        <input name="reason" className="grow" placeholder="Lý do (≥ 5 ký tự)" required />
        <Button variant="pri" type="submit" icon="plus" busy={asking}>Gửi yêu cầu duyệt</Button>
      </form>
      {ap.error && <ErrorBox error={ap.error} retry={ap.reload} />}
      <Async state={ap}>{(rows) => (
        <Table rows={rows} empty={<Empty text="Không có yêu cầu duyệt" icon="shield" />} columns={[
          { key: 'id', label: 'Mã', render: (a) => '#' + a.id },
          { key: 'type', label: 'Loại', render: (a) => TYPES[a.type] || a.type },
          { key: 'amount', label: 'Số tiền', num: true, render: (a) => money(a.amount) },
          { key: 'reason', label: 'Lý do' },
          { key: 'requester', label: 'Người yêu cầu' },
          { key: 'act', label: '', render: (a) => isMgr && (
            <>
              <Button variant="pri" icon="check" onClick={() => actAp(a.id, 'approve')}>Duyệt</Button>{' '}
              <Button variant="danger" icon="x" onClick={() => actAp(a.id, 'reject')}>Từ chối</Button>
            </>
          ) },
        ]} />
      )}</Async>
      <h4>Yêu cầu hoàn tiền</h4>
      {rf.error && <ErrorBox error={rf.error} retry={rf.reload} />}
      {rf.data && (
        <Table rows={open} empty={<Empty text="Không có yêu cầu hoàn tiền" icon="repeat" />} columns={[
          { key: 'receipt_code', label: 'Phiếu' },
          { key: 'amount', label: 'Số tiền', num: true, render: (f) => money(f.amount) },
          { key: 'reason', label: 'Lý do' },
          { key: 'status', label: 'Trạng thái', render: (f) => <>{f.status}{f.needs_special ? ' (dịch vụ đã thực hiện)' : ''}</> },
          { key: 'act', label: '', render: (f) => (
            <>
              {f.status === 'requested' && isMgr && (
                <>
                  <Button variant="pri" onClick={() => actRf(f.id, 'approve')}>Duyệt</Button>{' '}
                  <Button variant="danger" onClick={() => actRf(f.id, 'reject')}>Từ chối</Button>
                </>
              )}
              {f.status === 'approved' && <Button variant="pri" icon="banknote" onClick={() => actRf(f.id, 'pay')}>Chi tiền</Button>}
            </>
          ) },
        ]} />
      )}
    </details>
  );
}
