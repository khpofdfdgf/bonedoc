// KT-28: báo cáo kho và đối tác. KT-29: tra cứu nhật ký thao tác của kho.
// Quyền theo máy chủ: báo cáo gộp + đối tác = quản lý, kế toán; giá trị tồn + bán chạy/tồn chậm = thêm dược sĩ; nhật ký = quyền pharmacy.audit.
// Chỉ gọi API khi vai trò được phép (dược sĩ không gọi báo cáo gộp nên không còn lỗi 403).
import { useState } from 'react';
import { useApi } from '../lib/hooks.js';
import { date, money, qs, today } from '../lib/format.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Empty, Field, Icon, Stat, Stats, Table, Toolbar } from '../ui/index.js';
import { DownloadButton } from './pharmacy-stock/common.jsx';

const FROM0 = () => today().slice(0, 8) + '01';

// Thanh chọn kỳ: bấm "Xem" mới áp dụng
function useRange(init) {
  const [draft, setDraft] = useState(init);
  const [range, setRange] = useState(init);
  const bar = (extra) => (
    <Toolbar>
      <Field label="Từ"><input type="date" value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} /></Field>
      <Field label="Đến"><input type="date" value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} /></Field>
      <Button variant="pri" icon="search" onClick={() => setRange({ ...draft })}>Xem</Button>
      {extra}
    </Toolbar>
  );
  return [range, bar];
}

export default function PhReports() {
  const { hasRole, can } = useSession();
  const canRp = hasRole('manager') || hasRole('accountant');
  const canAudit = can('pharmacy.audit');
  const tabs = [
    canRp && ['gop', 'Báo cáo gộp'],
    ['value', 'Giá trị tồn'],
    ['movers', 'Bán chạy & tồn chậm'],
    canRp && ['partners', 'Đối tác'],
    canAudit && ['audit', 'Nhật ký thao tác'],
  ].filter(Boolean);
  const [tab, setTab] = useState(tabs[0][0]);
  return (
    <div data-page="ph_reports">
      <div className="tabs" role="tablist">
        {tabs.map(([k, v]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : undefined} onClick={() => setTab(k)}>{v}</button>)}
      </div>
      {!canRp && <p className="muted">Báo cáo gộp theo chi nhánh và báo cáo đối tác dành cho quản lý và kế toán.</p>}
      {tab === 'gop' && <Consolidated />}
      {tab === 'value' && <Value />}
      {tab === 'movers' && <Movers />}
      {tab === 'partners' && <Partners />}
      {tab === 'audit' && <Audit />}
    </div>
  );
}

const SUM_KEYS = ['stock_value', 'retail_revenue', 'b2b_revenue', 'purchases', 'destroyed'];

function Consolidated() {
  const [range, bar] = useRange({ from: FROM0(), to: today() });
  const q = `from=${range.from}&to=${range.to}`;
  const st = useApi('/api/ph/reports/consolidated?' + q);
  return (
    <>
      {bar(<>
        <DownloadButton url={`/api/ph/reports/consolidated?format=csv&${q}`} name="bao-cao-gop.csv">Xuất Excel (CSV)</DownloadButton>
        <DownloadButton url={`/api/ph/reports/consolidated?format=pdf&${q}`} name="bao-cao-gop.pdf">Tải PDF</DownloadButton>
      </>)}
      <Async state={st}>
        {(r) => (
          <Card title="Theo chi nhánh trong phạm vi báo cáo của bạn">
            <Table rows={r.rows} rowKey={(x, i) => x.branch_id ?? i} empty="Không có dữ liệu" columns={[
              { key: 'branch_name', label: 'Chi nhánh' },
              { key: 'stock_value', label: 'Giá trị tồn', num: true, render: (x) => money(x.stock_value) },
              { key: 'retail_revenue', label: 'Bán lẻ', num: true, render: (x) => money(x.retail_revenue) },
              { key: 'b2b_revenue', label: 'Bán buôn', num: true, render: (x) => money(x.b2b_revenue) },
              { key: 'purchases', label: 'Nhập hàng', num: true, render: (x) => money(x.purchases) },
              { key: 'destroyed', label: 'Hủy', num: true, render: (x) => money(x.destroyed) },
            ]} foot={<tr><td><b>Tổng</b></td>{SUM_KEYS.map((k) => <td key={k} className="num"><b>{money(r.total[k])}</b></td>)}</tr>} />
          </Card>
        )}
      </Async>
    </>
  );
}

function Value() {
  const st = useApi('/api/ph/reports/inventory-value');
  return (
    <Async state={st}>
      {(r) => (
        <>
          <Toolbar><DownloadButton url="/api/ph/reports/inventory-value?format=pdf" name="gia-tri-ton.pdf">Tải PDF</DownloadButton></Toolbar>
          <Stats><Stat label="Tổng giá trị tồn" value={money(r.total)} /></Stats>
          <Card>
            <Table rows={r.rows} rowKey={(x, i) => x.branch_id ?? i} empty="Không có dữ liệu" columns={[
              { key: 'branch_name', label: 'Chi nhánh' },
              { key: 'lots', label: 'Số lô', num: true },
              { key: 'value', label: 'Giá trị', num: true, render: (x) => money(x.value) },
              { key: 'expired_value', label: 'Trong đó hết hạn', num: true, render: (x) => money(x.expired_value) },
            ]} />
          </Card>
        </>
      )}
    </Async>
  );
}

function Movers() {
  const [range, bar] = useRange({ from: FROM0(), to: today() });
  const st = useApi(`/api/ph/reports/movers?from=${range.from}&to=${range.to}`);
  return (
    <>
      {bar(<DownloadButton url={`/api/ph/reports/movers?format=pdf&from=${range.from}&to=${range.to}`} name="ban-chay-ton-cham.pdf">Tải PDF</DownloadButton>)}
      <Async state={st}>
        {(r) => (
          <>
            <Card title="Bán chạy">
              <Table rows={r.top} rowKey={(x, i) => x.drug_id ?? i} empty="Chưa có xuất kho trong kỳ" emptyIcon="chart" columns={[
                { key: 'name', label: 'Thuốc' },
                { key: 'qty', label: 'Số lượng xuất', num: true },
              ]} />
            </Card>
            <Card title="Tồn chậm (có tồn, không xuất trong kỳ)">
              <Table rows={r.slow} rowKey={(x, i) => x.drug_id ?? i} empty="Không có" emptyIcon="package" columns={[
                { key: 'name', label: 'Thuốc' },
                { key: 'on_hand', label: 'Tồn', num: true },
              ]} />
            </Card>
          </>
        )}
      </Async>
    </>
  );
}

function Partners() {
  const [range, bar] = useRange({ from: FROM0(), to: today() });
  const st = useApi(`/api/ph/reports/partners?from=${range.from}&to=${range.to}`);
  const pdfBtn = <DownloadButton url={`/api/ph/reports/partners?format=pdf&from=${range.from}&to=${range.to}`} name="bao-cao-doi-tac.pdf">Tải PDF</DownloadButton>;
  const tb = (rows, cols) => (
    <Table rows={rows} rowKey={(x, i) => i} empty={<Empty text="Không có dữ liệu" icon="handshake" />} columns={cols.map(([label, key, isMoney]) => ({
      key, label, num: !!isMoney, render: (x) => (isMoney ? money(x[key]) : x[key]),
    }))} />
  );
  return (
    <>
      {bar(pdfBtn)}
      <Async state={st}>
        {(r) => (
          <>
            <Card title="Hoa hồng">{tb(r.commission, [['Đối tác', 'partner_name'], ['Trạng thái', 'status'], ['Trả', 'total_pay', 1], ['Thu', 'total_receive', 1], ['Ròng', 'net', 1]])}</Card>
            <Card title="Chuyển tuyến">{tb(r.referrals, [['Bệnh viện', 'partner_name'], ['Số ca', 'cases']])}</Card>
            <Card title="Xét nghiệm gửi ngoài">{tb(r.lab, [['Phòng XN', 'partner_name'], ['Số mẫu', 'samples'], ['Giá gốc', 'cost', 1], ['Giá bán', 'price', 1]])}</Card>
            <Card title="Doanh thu bảo hiểm đã thanh toán">{tb(r.insurance, [['Công ty', 'partner_name'], ['Số hồ sơ', 'claims'], ['Đã nhận', 'paid', 1]])}</Card>
          </>
        )}
      </Async>
    </>
  );
}

function Audit() {
  const [draft, setDraft] = useState({ entity: '', user_id: '', from: '', to: '' });
  const [f, setF] = useState(draft);
  const st = useApi('/api/ph/audit' + qs(f));
  const set = (k) => (e) => setDraft({ ...draft, [k]: e.target.value });
  return (
    <>
      <Toolbar>
        <input aria-label="Đối tượng" placeholder="Đối tượng (vd. ph_batch)" value={draft.entity} onChange={set('entity')} />
        <input aria-label="Mã người dùng" type="number" placeholder="Mã người dùng" value={draft.user_id} onChange={set('user_id')} />
        <Field label="Từ"><input type="date" value={draft.from} onChange={set('from')} /></Field>
        <Field label="Đến"><input type="date" value={draft.to} onChange={set('to')} /></Field>
        <Button variant="pri" icon="search" onClick={() => setF({ ...draft })}>Tra cứu</Button>
      </Toolbar>
      <Async state={st}>
        {(r) => (
          <Card>
            <p className="muted"><Icon name="log" size={14} /> Nhật ký chỉ thêm, không sửa hoặc xóa được qua giao diện.</p>
            <Table rows={r} rowKey={(x, i) => x.id ?? i} empty="Không có bản ghi" emptyIcon="log" columns={[
              { key: 'at', label: 'Thời điểm', render: (x) => date(x.at) },
              { key: 'username', label: 'Người' },
              { key: 'action', label: 'Thao tác' },
              { key: 'entity', label: 'Đối tượng', render: (x) => `${x.entity ?? ''} ${x.entity_id || ''}` },
              { key: 'ip', label: 'IP' },
              { key: 'detail', label: 'Chi tiết', className: 'muted', render: (x) => String(x.detail || '').slice(0, 160) },
            ]} />
          </Card>
        )}
      </Async>
    </>
  );
}
