// Tab "Chỉ định CLS" (bác sĩ/điều dưỡng): theo dõi chỉ định, mã vạch phiếu và kết quả.
// Xét nghiệm/CĐHA do kỹ thuật viên trả ở tab "Xét nghiệm & CĐHA"; thủ thuật khác ghi kết quả tại đây.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { formData } from '../lib/form.js';
import { date } from '../lib/format.js';
import { useAction, useApi } from '../lib/hooks.js';
import { Async, Button, Card, Empty, Select, Table, Tag, Toolbar } from '../ui/index.js';

const A = '/api/clinical';
const LAB = ['lab', 'imaging'];
const CAT = { lab: 'Xét nghiệm', imaging: 'CĐHA', procedure: 'Thủ thuật', exam: 'Khám' };
const ST = { ordered: ['warn', 'Chờ thực hiện'], done: ['ok', 'Có kết quả'], cancelled: ['bad', 'Đã hủy'] };

function ResultForm({ o, onDone }) {
  const [save, busy] = useAction((b) => api(`${A}/orders/${o.id}/result`, 'POST', b), { ok: 'Đã lưu kết quả', after: onDone });
  return (
    <form className="toolbar" style={{ margin: 0 }} onSubmit={(e) => { e.preventDefault(); save(formData(e.currentTarget)); }}>
      <input name="result" placeholder="Kết quả" required aria-label="Kết quả" />
      <Button type="submit" icon="save" iconSize={14} busy={busy}>Lưu</Button>
    </form>
  );
}

export default function ClinOrders() {
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const st = useApi(`${A}/orders${status ? `?status=${status}` : ''}`);
  const s = q.trim().toLowerCase();
  return (
    <div data-page="clin_orders">
      <Toolbar>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm bệnh nhân, dịch vụ, mã vạch" style={{ minWidth: 260 }} aria-label="Tìm chỉ định" />
        <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Lọc trạng thái" placeholder="Mọi trạng thái" options={Object.entries(ST).map(([k, v]) => [k, v[1]])} />
        <Button variant="ghost" icon="refresh" onClick={st.reload}>Làm mới</Button>
      </Toolbar>
      <Async state={st}>
        {(rows) => {
          const list = rows.filter((o) => !s || `${o.full_name} ${o.service_name} ${o.barcode || ''}`.toLowerCase().includes(s));
          return (
            <Card>
              <Table rows={list} empty={<Empty text="Chưa có chỉ định cận lâm sàng" icon="scan" />} columns={[
                { key: 'full_name', label: 'Bệnh nhân' },
                { key: 'service_name', label: 'Dịch vụ' },
                { key: 'category', label: 'Nhóm', render: (o) => CAT[o.category] || o.category },
                { key: 'barcode', label: 'Mã vạch', render: (o) => o.barcode || '' },
                { key: 'created_at', label: 'Lúc chỉ định', render: (o) => date(o.created_at) },
                { key: 'status', label: 'Trạng thái', render: (o) => { const t = ST[o.status] || ['', o.status]; return <Tag tone={t[0]}>{t[1]}</Tag>; } },
                { key: 'result', label: 'Kết quả', render: (o) => (o.status === 'done' ? o.result : o.status === 'cancelled' ? ''
                  : LAB.includes(o.category) ? <span className="muted">Chờ kỹ thuật viên</span> : <ResultForm o={o} onDone={st.reload} />) },
              ]} />
            </Card>
          );
        }}
      </Async>
    </div>
  );
}
