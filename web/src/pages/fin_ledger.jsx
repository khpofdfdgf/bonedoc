// Sổ cái & thuế: bút toán, sổ cái, công nợ chi tiết, bảng cân đối phát sinh, kỳ kế toán, lãi lỗ & ngân sách, thuế.
// Vai trò: accountant, manager. Số liệu tạm tính đều kèm ghi chú "Tham khảo, kế toán xác nhận" (do máy chủ trả).
// Trang cũ vẽ lại bằng App.go(tab): ở đây "Xem" / ghi sổ đổi khóa của thẻ đang mở để tải lại.
import { useState } from 'react';
import { useAction, useApi } from '../lib/hooks.js';
import { Button, Tabs, toast } from '../ui/index.js';
import { FIN, FilterBar, ErrorOrNull, fin, rangeQs, useFilter, useScope } from './finance/common.jsx';
import { GeneralLedger, Journal, Periods, SubLedger, Trial } from './finance/ledger-books.jsx';
import { Pnl, Tax } from './finance/ledger-tax.jsx';

const TABS = [
  { key: 'je', icon: 'log', label: 'Bút toán' }, { key: 'gl', icon: 'database', label: 'Sổ cái' }, { key: 'sub', icon: 'users', label: 'Công nợ chi tiết' },
  { key: 'tb', icon: 'table', label: 'Bảng cân đối' }, { key: 'pr', icon: 'clock', label: 'Kỳ kế toán' }, { key: 'pl', icon: 'chart', label: 'Lãi lỗ & ngân sách' },
  { key: 'tx', icon: 'percent', label: 'Thuế' },
];

export default function FinLedger({ params }) {
  const [tab, setTab] = useState(TABS.some((t) => t.key === params?.tab) ? params.tab : 'je');
  const [mem, setMem] = useState({ glAccount: '131', subAccount: '131' });   // tài khoản đang xem, giữ khi đổi kỳ/xem lại
  const [bump, setBump] = useState(0);
  const scope = useScope();
  const flt = useFilter();
  const accounts = useApi(FIN + '/gl/accounts');
  const q = rangeQs(flt.applied);
  const key = `${flt.n}-${bump}`;
  const refresh = () => setBump((x) => x + 1);

  const [post, posting] = useAction(async () => fin('/gl/post', 'POST', {}), {
    after: (r) => {
      const n = r.receipt + r.payment + r.refund + r.advance + r.invoice + r.cashbook + r.receipt_cancel + r.invoice_void;
      toast(n ? `Đã ghi sổ ${n} bút toán tự động` : 'Không có chứng từ mới cần ghi sổ');
      if (r.unmapped.length) toast(`${r.unmapped.length} phiếu sổ quỹ chưa có tài khoản ánh xạ`, true);
      refresh();
    },
  });
  const acc = accounts.data?.accounts || [];
  const common = { q, accounts: acc, mem, setMem, refresh };
  return (
    <div data-page="fin_ledger">
      <FilterBar scope={scope} flt={flt}>
        <Button variant="ghost" icon="database" onClick={() => post()} busy={posting} title="Sinh bút toán từ phiếu thu, thanh toán, hóa đơn, sổ quỹ chưa lên sổ">Ghi sổ tự động</Button>
      </FilterBar>
      <ErrorOrNull state={accounts} />
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'je' && <Journal key={key} {...common} />}
      {tab === 'gl' && <GeneralLedger key={key} {...common} />}
      {tab === 'sub' && <SubLedger key={key} {...common} />}
      {tab === 'tb' && <Trial key={key} q={q} />}
      {tab === 'pr' && <Periods key={key} q={q} refresh={refresh} />}
      {tab === 'pl' && <Pnl key={key} q={q} />}
      {tab === 'tx' && <Tax key={key} q={q} />}
    </div>
  );
}
