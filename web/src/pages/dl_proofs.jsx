// Xem ảnh xác nhận giao hàng. Chỉ người có quyền delivery.proof_view; mỗi lần xem ghi nhật ký ở máy chủ.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { formData } from '../lib/form.js';
import { useAction, useApi } from '../lib/hooks.js';
import { qs } from '../lib/format.js';
import { date } from '../lib/format.js';
import { Async, Button, Card, Field, Icon, Table, Tag, Toolbar, promptBox, toast } from '../ui/index.js';
import { REASONS, useProofViewer } from './delivery/common.jsx';

export default function DlProofs() {
  const [range, setRange] = useState({});
  const rows = useApi('/api/delivery/proofs' + (range.from && range.to ? qs(range) : ''));
  const [view, viewer] = useProofViewer();
  const [hold, busy] = useAction(async (p) => {
    const on = !p.legal_hold;
    let why = '';
    if (on) {
      why = await promptBox('Lý do giữ ảnh (khiếu nại, tranh chấp)', { required: true });
      if (!why) return undefined;
    }
    await api(`/api/delivery/${p.delivery_id}/proofs/${p.id}/hold`, 'POST', { hold: on, reason: why });
    toast(on ? 'Đã giữ ảnh, không tự xóa' : 'Đã bỏ giữ');
    return rows.reload();
  });
  const columns = [
    { key: 'code', label: 'Đơn' },
    { key: 'kind', label: 'Loại', render: (p) => (p.kind === 'delivered' ? <Tag tone="ok">Đã giao</Tag> : <Tag tone="bad">Thất bại</Tag>) },
    { key: 'at', label: 'Thời điểm', render: (p) => date(p.at) },
    { key: 'by_name', label: 'Người giao' },
    { key: 'who', label: 'Người nhận / lý do', render: (p) => `${p.recipient_name || ''} ${p.relation ? '(' + p.relation + ')' : ''} ${REASONS[p.reason] || ''}` },
    { key: 'otp', label: 'Mã nhận hàng', render: (p) => (p.kind === 'delivered' ? (p.otp_ok ? <Tag tone="ok">Khớp</Tag> : <Tag tone="bad">Không</Tag>) : '') },
    {
      key: 'act', label: '',
      render: (p) => {
        if (p.purged_at && !p.has_photo) return <span className="muted">Đã tự xóa {p.purged_at.slice(0, 10)}</span>;
        if (!p.has_photo) return null;
        return (
          <span className="inline">
            <Button icon="eye" onClick={() => view(p.delivery_id, p.id)}>Xem ảnh</Button>
            <Button variant="ghost" disabled={busy} onClick={() => hold(p)}>{p.legal_hold ? 'Bỏ giữ' : 'Giữ do khiếu nại'}</Button>
            {p.legal_hold ? <Tag tone="warn">Đang giữ</Tag> : null}
          </span>
        );
      },
    },
  ];
  return (
    <div data-page="dl_proofs">
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setRange(formData(e.currentTarget)); }}>
        <Field label="Từ ngày"><input type="date" name="from" defaultValue={range.from || ''} /></Field>
        <Field label="Đến ngày"><input type="date" name="to" defaultValue={range.to || ''} /></Field>
        <Button type="submit" icon="search">Lọc</Button>
        <span className="grow muted"><Icon name="shield" size={14} /> Ảnh được mã hóa, tự xóa theo thời hạn lưu, mỗi lần xem được ghi nhật ký.</span>
      </form>
      <Async state={rows}>
        {(data) => <Card><Table rows={data} columns={columns} empty="Chưa có ảnh xác nhận" emptyIcon="camera" /></Card>}
      </Async>
      {viewer}
    </div>
  );
}
