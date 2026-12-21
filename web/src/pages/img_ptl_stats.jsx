// Cổng đối tác CĐHA: đối soát ca chụp theo tháng (số ca đã nộp, đã được phòng khám nhận, thành tiền theo giá đối tác).
import { useState } from 'react';
import { useApi } from '../lib/hooks.js';
import { money, thisMonth } from '../lib/format.js';
import { saveCsv } from '../lib/download.js';
import { Async, Button, Card, Empty, Stat, Stats, Table, Tag } from '../ui/index.js';
import { MODALITIES, STATUS, stamp } from './imaging/common.js';

export default function ImgPtlStats() {
  const [month, setMonth] = useState(thisMonth());
  const st = useApi(`/api/imaging/ptl/stats?month=${month}`);
  return (
    <div data-page="img_ptl_stats">
      <div className="toolbar">
        <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Tháng" style={{ minHeight: 44 }} />
        <Button icon="refresh" iconOnly title="Tải lại" onClick={st.reload} />
      </div>
      <Async state={st}>
        {(d) => (
          <>
            <Stats>
              <Stat label="Ca đã nộp trong tháng" value={d.submitted} icon="scan" />
              <Stat label="Phòng khám đã nhận" value={d.completed} icon="check" />
              <Stat label="Thành tiền (giá đối tác)" value={money(d.amount)} icon="wallet" />
              <Stat label="Đã được nhận kết quả" value={money(d.amount_accepted)} icon="circle-check" />
            </Stats>
            <Card title="Ca đang xử lý">
              <p>Chờ chụp: <b>{d.open.sent}</b> · Đã hẹn: <b>{d.open.scheduled}</b> · Đang chụp: <b>{d.open.in_progress}</b></p>
              {Object.keys(d.by_modality).length > 0 && <p className="muted">Theo loại: {Object.entries(d.by_modality).map(([k, v]) => `${MODALITIES[k] || k}: ${v}`).join(' · ')}</p>}
            </Card>
            <Card title={`Chi tiết tháng ${month}`} actions={d.rows.length > 0 && <Button icon="download" onClick={() => saveCsv(`doi-soat-cdha-${month}.csv`, d.rows)}>Tải CSV</Button>}>
              <Table rows={d.rows} rowKey={(r) => r.code} empty={<Empty text="Chưa có ca nào nộp trong tháng này" icon="scan" />} columns={[
                { key: 'code', label: 'Mã ca' },
                { key: 'submitted_at', label: 'Nộp lúc', render: (r) => stamp(r.submitted_at) },
                { key: 'modality', label: 'Loại', render: (r) => `${MODALITIES[r.modality] || r.modality}${r.body_part ? ' · ' + r.body_part : ''}` },
                { key: 'status', label: 'Trạng thái', render: (r) => <Tag tone={STATUS[r.status][0]}>{STATUS[r.status][1]}</Tag> },
                { key: 'partner_cost', label: 'Thành tiền', num: true, render: (r) => money(r.partner_cost) },
              ]} />
            </Card>
          </>
        )}
      </Async>
    </div>
  );
}
