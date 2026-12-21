// Thu hộ (COD): thu ngân nhận tiền người giao nộp cuối ca, đối chiếu từng đơn.
// Đủ -> "Nhận đủ" (ghi sổ quỹ tiền mặt); lệch -> "Ghi nhận lệch" (bắt buộc ghi chú).
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { money } from '../lib/format.js';
import { Async, Button, Card, Icon, Select, Stat, Stats, Table, Tag, toast } from '../ui/index.js';
import { fin, stateOf } from './billing/common.js';
import { FormDialog } from './billing/FormDialog.jsx';

const FLAG = { ok: ['ok', 'Khớp'], not_delivered: ['bad', 'Chưa giao'], no_cod: ['warn', 'Không thu hộ'], duplicate: ['bad', 'Đã nhận ở phiếu khác'], missing: ['bad', 'Không thấy đơn'] };
const ST = { submitted: ['warn', 'Chờ nhận'], received: ['ok', 'Đã nhận đủ'], disputed: ['bad', 'Lệch'] };
const STATUS_OPTS = { submitted: 'Chờ nhận', received: 'Đã nhận đủ', disputed: 'Lệch', all: 'Tất cả' };

export default function FinCod() {
  const [status, setStatus] = useState('submitted');
  const [sel, setSel] = useState(null);
  const shift = useApi('/api/finance/shifts/current');
  const list = useApi('/api/finance/cod/handovers?status=' + status);
  const detail = useApi(sel ? '/api/finance/cod/handovers/' + sel : null);
  const first = useRef(true);
  // Mở sẵn phiếu đầu tiên để thu ngân đối chiếu ngay
  useEffect(() => {
    if (first.current && list.data) { first.current = false; if (list.data[0]) setSel(list.data[0].id); }
  }, [list.data]);
  const refresh = () => { shift.reload(); list.reload(); if (sel) detail.reload(); };
  const cur = shift.data?.shift;

  return (
    <div data-page="fin_cod">
      <div className="toolbar">
        {cur
          ? <Tag tone="ok"><Icon name="check" size={14} /> Ca đang mở: quầy {cur.counter} · quỹ {money(shift.data.cash_balance)}</Tag>
          : shift.data && <Tag tone="warn"><Icon name="alert-triangle" size={14} /> Chưa mở ca: cần mở ca ở tab Sổ quỹ & ca trước khi nhận tiền</Tag>}
        <Select aria-label="Trạng thái" value={status} onChange={(e) => { setStatus(e.target.value); setSel(null); }} options={STATUS_OPTS} />
        <Button variant="ghost" icon="refresh" onClick={refresh}>Làm mới</Button>
      </div>
      <Card title="Phiếu nộp tiền thu hộ" icon="truck">
        <Async state={list}>{(rows) => (
          <Table rows={rows} empty="Không có phiếu nộp tiền" emptyIcon="truck" rowClass={(h) => (sel === h.id ? 'on' : '')} columns={[
            { key: 'code', label: 'Mã phiếu', render: (h) => h.code || '#' + h.id },
            { key: 'shipper_name', label: 'Người giao' },
            { key: 'delivery_count', label: 'Số đơn', num: true },
            { key: 'amount', label: 'Người giao nộp', num: true, render: (h) => money(h.amount) },
            { key: 'expected', label: 'Theo đơn đã giao', num: true, render: (h) => money(h.expected) },
            { key: 'diff', label: 'Chênh lệch', num: true, render: (h) => (h.diff ? <Tag tone="bad">{money(h.diff)}</Tag> : '0') },
            { key: 'status', label: 'Trạng thái', render: (h) => { const [t, l] = stateOf(ST, h.status); return <Tag tone={t}>{l}</Tag>; } },
            { key: 'act', label: '', render: (h) => <Button variant="ghost" icon="eye" onClick={() => setSel(h.id)}>Đối chiếu</Button> },
          ]} />
        )}</Async>
      </Card>
      {sel && <Async state={detail}>{(d) => <Handover key={sel} d={d} id={sel} onDone={refresh} />}</Async>}
    </div>
  );
}

function Handover({ d, id, onDone }) {
  const h = d.handover;
  const pending = h.status === 'submitted';
  const [dispute, setDispute] = useState(false);
  const [receive, receiving] = useAction(async () => { await fin(`/cod/handovers/${id}/receive`, 'POST', {}); }, { ok: 'Đã nhận tiền và ghi sổ quỹ', after: onDone });
  const [t, l] = stateOf(ST, h.status);
  return (
    <Card title={<>Phiếu {h.code || '#' + h.id} · {h.shipper_name} <Tag tone={t}>{l}</Tag></>}>
      <Stats>
        <Stat label="Người giao nộp" value={money(h.amount)} />
        <Stat label="Theo các đơn đã giao" value={money(d.expected)} />
        <Stat label="Chênh lệch" value={d.diff ? <Tag tone="bad">{money(d.diff)}</Tag> : 'Khớp'} />
        {h.received_amount != null && <Stat label="Thực nhận" value={money(h.received_amount)} />}
      </Stats>
      <Table rows={d.lines} rowKey={(x, i) => x.delivery_id ?? i} columns={[
        { key: 'code', label: 'Đơn', render: (x) => x.code || '#' + x.delivery_id },
        { key: 'recipient_name', label: 'Người nhận', render: (x) => x.recipient_name || '' },
        { key: 'status', label: 'Trạng thái đơn', render: (x) => x.status || '-' },
        { key: 'cod_amount', label: 'Tiền thu hộ', num: true, render: (x) => money(x.cod_amount) },
        { key: 'flag', label: 'Đối chiếu', render: (x) => { const [tt, ll] = stateOf(FLAG, x.flag); return <Tag tone={tt}>{ll}</Tag>; } },
      ]} />
      {h.note && <p><b>Ghi chú:</b> {h.note}</p>}
      {h.cashbook_ref && <p className="muted">Sổ quỹ: {h.cashbook_ref}</p>}
      {pending && (
        <div className="toolbar">
          <Button variant="pri" icon="check" busy={receiving} disabled={!d.ok} title={d.ok ? '' : 'Có đơn không khớp: dùng Ghi nhận lệch'} onClick={receive}>Nhận đủ {money(h.amount)}</Button>
          <Button variant="danger" icon="alert-triangle" onClick={() => setDispute(true)}>Ghi nhận lệch</Button>
        </div>
      )}
      <FormDialog open={dispute} title="Ghi nhận lệch" icon="alert-triangle" danger onClose={() => setDispute(false)}
        fields={[{ name: 'received_amount', label: 'Số tiền thực nhận (₫)', type: 'number', value: 0, required: true }, { name: 'note', label: 'Ghi chú (bắt buộc, ≥ 5 ký tự)', required: true }]}
        onSubmit={async (v) => {
          try { await fin(`/cod/handovers/${id}/dispute`, 'POST', { received_amount: Number(v.received_amount), note: v.note }); } catch { return; }
          toast('Đã ghi nhận lệch');
          setDispute(false);
          onDone();
        }} />
    </Card>
  );
}
