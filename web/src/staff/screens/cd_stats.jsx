// Đối soát theo tháng (đối tác CĐHA): số ca đã nộp/được nhận, theo loại chụp, tiền đối tác, danh sách ca. API: GET /api/imaging/ptl/stats?month=YYYY-MM
import { useState } from 'react';
import { api, go, money, today, useApi } from '../lib.js';
import { Badge, Btn, Empty, Item, Load, Screen, Section } from '../ui.js';
import { MODALITY, modalityLabel, shiftMonth, slotText } from '../cd/lib.js';
import '../cd/cd.css';

export const tab = 'cd_stats';
const thisMonthOf = () => today().slice(0, 7);

export default function CdStats() {
  const [month, setMonth] = useState(thisMonthOf());
  const st = useApi(`/api/imaging/ptl/stats?month=${month}`);
  const open = async (code) => {
    try { const o = await api(`/api/imaging/ptl/lookup?code=${encodeURIComponent(code)}`, 'GET', undefined, { quiet: true }); go('cd_case', { id: o.id }); } catch { /* ca không còn: đã có toast ở lần tải kế */ }
  };
  return (
    <Screen title="Đối soát">
      <div className="pa-stack">
        <div className="cd-month">
          <Btn kind="secondary" icon="arrow-left" aria-label="Tháng trước" onClick={() => setMonth(shiftMonth(month, -1))} data-cd="prev" />
          <b data-cd="month">Tháng {month.slice(5)}/{month.slice(0, 4)}</b>
          <Btn kind="secondary" icon="chevron-right" aria-label="Tháng sau" disabled={month >= thisMonthOf()} onClick={() => setMonth(shiftMonth(month, 1))} data-cd="next" />
        </div>
        <Load s={st}>
          {(d) => (
            <>
              <div className="cd-stats" data-cd="stats">
                <div className="cd-stat"><b>{d.submitted}</b><span>Ca đã nộp</span></div>
                <div className="cd-stat"><b>{d.completed}</b><span>Phòng khám đã nhận</span></div>
                <div className="cd-stat"><b>{money(d.amount)}</b><span>Tiền đối tác (đã nộp)</span></div>
                <div className="cd-stat"><b>{money(d.amount_accepted)}</b><span>Đã được nhận</span></div>
              </div>
              <Section title="Theo loại chụp">
                {Object.keys(d.by_modality || {}).length ? (
                  <div className="cd-badges">{Object.entries(d.by_modality).map(([m, n]) => <Badge key={m} tone="brand">{MODALITY[m] ? modalityLabel(m) : m}: {n}</Badge>)}</div>
                ) : <p className="pa-muted">Chưa có ca nộp trong tháng.</p>}
              </Section>
              <Section title="Đang mở (cả các tháng)">
                <div className="cd-badges"><Badge tone="info">Mới {d.open?.sent ?? 0}</Badge><Badge tone="brand">Đã hẹn {d.open?.scheduled ?? 0}</Badge><Badge tone="warn">Đang chụp {d.open?.in_progress ?? 0}</Badge></div>
              </Section>
              <Section title={`Ca trong tháng (${d.rows?.length || 0})`}>
                {d.rows?.length ? (
                  <div className="pa-list" data-cd="rows">
                    {d.rows.map((x) => (
                      <Item key={x.code} icon="clipboard-list" title={x.code} sub={`${modalityLabel(x.modality)}${x.body_part ? ' · ' + x.body_part : ''} · nộp ${slotText(x.submitted_at)}`}
                        right={<span>{money(x.partner_cost)}<br /><Badge tone={x.status === 'completed' ? 'ok' : 'info'}>{x.status === 'completed' ? 'Đã nhận' : 'Đã nộp'}</Badge></span>}
                        onClick={() => open(x.code)} />
                    ))}
                  </div>
                ) : <Empty icon="chart" title="Chưa có ca" text="Chưa có ca nào được nộp trong tháng này." />}
              </Section>
            </>
          )}
        </Load>
      </div>
    </Screen>
  );
}
