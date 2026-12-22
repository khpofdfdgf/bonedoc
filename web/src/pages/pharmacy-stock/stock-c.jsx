// Kho thuốc: tab Hủy thuốc, Sổ thuốc KSĐB, Báo cáo & thẻ kho.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { formData } from '../../lib/form.js';
import { date, money, today } from '../../lib/format.js';
import { Async, Button, Card, Field, FormGrid, Select, Table, Tag, Toolbar } from '../../ui/index.js';
import { DownloadButton, StatusTag, TabNote, useMulti } from './common.jsx';

// ---------- Hủy thuốc
const DS_ST = { pending: ['warn', 'Chờ duyệt'], approved: ['ok', 'Đã duyệt'] };

export function DestroyTab({ canApprove }) {
  const st = useMulti(['/api/ph/destructions', '/api/ph/stock']);
  const [create, saving] = useAction(async (body) => api('/api/ph/destructions', 'POST', body), { ok: 'Đã lập phiếu hủy', after: st.reload });
  const [approve] = useAction(async (id) => api(`/api/ph/destructions/${id}/approve`, 'POST', {}), { after: st.reload });
  const submit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = formData(form);
    const ok = await create({
      reason: f.reason, method: f.method || undefined, witness: f.witness || undefined,
      council: String(f.council || '').split('\n').map((x) => x.trim()).filter(Boolean),
      items: [{ batch_id: Number(f.batch_id), qty: f.qty }],
    });
    if (ok) form.reset();
  };
  return (
    <Async state={st}>
      {([list, s]) => (
        <>
          <form className="card" onSubmit={submit}>
            <h3>Lập phiếu hủy</h3>
            <FormGrid>
              <Field label="Lô"><Select name="batch_id" options={s.batches.map((x) => [x.id, `${x.drug_name} - lô ${x.batch_no} (tồn ${x.qty_on_hand}, hạn ${x.expiry_date})`])} /></Field>
              <Field label="Số lượng hủy"><input name="qty" type="number" step="any" min="0" required /></Field>
              <Field label="Lý do"><input name="reason" required placeholder="Hết hạn, hỏng, thu hồi..." /></Field>
              <Field label="Phương pháp"><input name="method" /></Field>
              <Field label="Hội đồng hủy (mỗi dòng một người)"><textarea name="council" rows={2} /></Field>
              <Field label="Người chứng kiến"><input name="witness" /></Field>
            </FormGrid>
            <Toolbar style={{ margin: '10px 0 0' }}><Button variant="pri" type="submit" icon="save" busy={saving}>Lập phiếu</Button></Toolbar>
            <TabNote>Thuốc kiểm soát đặc biệt: biên bản cần tối thiểu hai thành viên hội đồng và người chứng kiến. Phiếu được duyệt mới trừ tồn.</TabNote>
          </form>
          <Card title="Phiếu hủy thuốc">
            <Table rows={list} empty="Chưa có phiếu hủy" emptyIcon="trash" columns={[
              { key: 'code', label: 'Số phiếu' },
              { key: 'reason', label: 'Lý do' },
              { key: 'total_value', label: 'Giá trị', num: true, render: (d) => money(d.total_value) },
              { key: 'status', label: 'Trạng thái', render: (d) => <StatusTag map={DS_ST} v={d.status} /> },
              { key: 'act', label: '', render: (d) => d.status === 'pending' && canApprove && <Button variant="pri" icon="check" onClick={() => approve(d.id)}>Duyệt</Button> },
            ]} />
          </Card>
        </>
      )}
    </Async>
  );
}

// ---------- Sổ thuốc kiểm soát đặc biệt (giữ nguyên ghi chú pháp lý)
export function ControlledTab() {
  const st = useApi('/api/ph/controlled/ledger');
  return (
    <Card title="Sổ theo dõi thuốc gây nghiện, hướng thần, tiền chất">
      <p className="muted">Chỉ ghi thêm, không sửa hoặc xóa. Thời hạn lưu theo cấu hình pháp lý.</p>
      <Async state={st}>
        {(rows) => (
          <Table rows={rows} rowKey={(x, i) => x.id ?? i} empty="Sổ chưa có phát sinh" emptyIcon="shield" columns={[
            { key: 'at', label: 'Thời điểm', render: (x) => date(x.at) },
            { key: 'drug_name', label: 'Thuốc' },
            { key: 'batch_no', label: 'Lô' },
            { key: 'type', label: 'Loại' },
            { key: 'rx_code', label: 'Đơn' },
            { key: 'recipient_name', label: 'Người nhận' },
            { key: 'qty_in', label: 'Nhập', num: true, render: (x) => x.qty_in || '' },
            { key: 'qty_out', label: 'Xuất', num: true, render: (x) => x.qty_out || '' },
            { key: 'balance', label: 'Số dư', num: true },
          ]} />
        )}
      </Async>
    </Card>
  );
}

// ---------- Báo cáo nhập-xuất-tồn và thẻ kho
export function ReportTab({ drugs, canWh }) {
  const [range, setRange] = useState({ from: today().slice(0, 8) + '01', to: today() });
  const [draft, setDraft] = useState(range);
  const [drug, setDrug] = useState('');
  const q = `from=${range.from}&to=${range.to}`;
  const nxt = useApi(`/api/ph/reports/nxt?${q}`);
  const led = useApi(drug ? '/api/ph/ledger?drug_id=' + drug : null);
  return (
    <>
      <Toolbar>
        <Field label="Từ ngày"><input type="date" value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} /></Field>
        <Field label="Đến ngày"><input type="date" value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} /></Field>
        <Button variant="pri" icon="search" onClick={() => (JSON.stringify(draft) === JSON.stringify(range) ? nxt.reload() : setRange(draft))}>Xem</Button>
        <DownloadButton url={`/api/ph/reports/nxt?${q}&format=csv`} name="nhap-xuat-ton.csv">Xuất Excel (CSV)</DownloadButton>
        <DownloadButton url={`/api/ph/reports/nxt?${q}&format=pdf`} name="nhap-xuat-ton.pdf">Tải PDF</DownloadButton>
      </Toolbar>
      <Card title="Nhập - xuất - tồn">
        <Async state={nxt}>
          {(rows) => (
            <Table rows={rows} rowKey={(x, i) => x.drug_id ?? i} empty="Không có phát sinh trong kỳ" emptyIcon="chart" columns={[
              { key: 'name', label: 'Thuốc' },
              { key: 'opening', label: 'Tồn đầu', num: true },
              { key: 'qty_in', label: 'Nhập', num: true },
              { key: 'qty_out', label: 'Xuất', num: true },
              { key: 'closing', label: 'Tồn cuối', num: true, render: (x) => <b>{x.closing}</b> },
            ]} />
          )}
        </Async>
      </Card>
      <Card title="Thẻ kho theo thuốc">
        {canWh ? (
          <Toolbar><Select aria-label="Chọn thuốc" value={drug} onChange={(e) => setDrug(e.target.value)} placeholder="Chọn thuốc" options={drugs.map((d) => [d.id, d.name])} /></Toolbar>
        ) : <p className="muted">Thẻ kho theo thuốc dành cho dược sĩ và quản lý.</p>}
        {drug && (
          <Async state={led}>
            {(rows) => (
              <Table rows={rows} rowKey={(x, i) => x.id ?? i} empty="Chưa có biến động" emptyIcon="list-ordered" columns={[
                { key: 'at', label: 'Thời điểm', render: (x) => date(x.at) },
                { key: 'batch_no', label: 'Lô' },
                { key: 'type', label: 'Loại' },
                { key: 'qty_change', label: 'Biến động', num: true, render: (x) => <Tag tone={x.qty_change < 0 ? 'warn' : 'ok'}>{x.qty_change > 0 ? '+' : ''}{x.qty_change}</Tag> },
                { key: 'balance_after', label: 'Số dư lô', num: true },
                { key: 'note', label: 'Ghi chú' },
              ]} />
            )}
          </Async>
        )}
      </Card>
    </>
  );
}
