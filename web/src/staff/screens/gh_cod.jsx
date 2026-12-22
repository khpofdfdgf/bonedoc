// Thu hộ: tiền đang giữ theo ngày, nộp tiền cho thu ngân. Nộp tiền cần mạng và hỏi lại (không xếp hàng khi mất mạng).
import { useState } from 'react';
import { api, useApi, useAction, today, addDays, dmy, money, toast } from '../lib.js';
import { Screen, Section, Load, Btn, Badge, Chips, Empty, ask } from '../ui.js';
import { codByDay } from '../gh/core.js';
import { canUseGh, NoAccess, needNet, netCall } from '../gh/parts.jsx';

const RANGES = [{ value: 'today', label: 'Hôm nay' }, { value: 'week', label: '7 ngày' }, { value: 'month', label: '30 ngày' }];
const HV = { received: ['ok', 'Đã nhận'], disputed: ['bad', 'Tranh chấp'], submitted: ['warn', 'Chờ nhận'] };

export default function GhCod({ me }) {
  const ok = canUseGh(me);
  const [range, setRange] = useState('today');
  const to = today(), from = range === 'today' ? to : addDays(to, range === 'week' ? -6 : -29);
  const st = useApi(ok ? `/api/delivery/cod?from=${from}&to=${to}` : null);
  const [submit, busy] = useAction(async (c) => {
    if (!needNet('Nộp tiền')) return undefined;
    const n = c.rows.filter((x) => !x.handed).length;
    if (!(await ask(`Nộp ${money(c.pending)} (${n} khoản thu hộ, ${dmy(c.from)}${c.to !== c.from ? ' - ' + dmy(c.to) : ''}) cho thu ngân? Thu ngân sẽ đối chiếu số tiền thực nhận.`, { title: 'Nộp tiền thu hộ', ok: 'Nộp tiền' }))) return undefined;
    return netCall(() => api('/api/delivery/cod/handover', 'POST', { from: c.from, to: c.to }), 'Nộp tiền');
  }, { after: (r) => { if (r) { toast(`Đã tạo phiếu nộp ${money(r.amount)}, chờ thu ngân xác nhận`); st.reload(); } } });
  if (!ok) return <Screen title="Thu hộ"><NoAccess /></Screen>;
  return (
    <Screen title="Thu hộ" actions={<Btn kind="ghost" icon="refresh" onClick={st.reload} aria-label="Làm mới" />}>
      <Chips label="Khoảng ngày" options={RANGES} value={range} onChange={setRange} />
      <Load s={st}>
        {(c) => {
          const days = codByDay(c.rows);
          return (
            <>
              <div className="gh-sum" data-gh="cod-sum">
                <div><b>{money(c.collected)}</b><span>Đã thu</span></div>
                <div><b>{money(c.handed)}</b><span>Đã nộp</span></div>
                <div><b data-gh="cod-pending">{money(c.pending)}</b><span>Chưa nộp</span></div>
              </div>
              {c.pending > 0 ? <Btn icon="banknote" busy={busy} onClick={() => submit(c)} data-gh-submit="handover">Nộp {money(c.pending)} cho thu ngân</Btn> : null}
              {days.length ? days.map((g) => (
                <Section key={g.day} title={`${dmy(g.day)} · ${money(g.total)}`}>
                  <div className="gh-card">
                    {g.rows.map((x) => (
                      <div className="gh-line" key={x.delivery_id}>
                        <span>{x.code} · {x.recipient_name || ''}</span><b>{money(x.amount)}</b>
                        {x.handed ? <Badge tone="ok">Đã nộp</Badge> : <Badge tone="warn">Chưa nộp</Badge>}
                      </div>
                    ))}
                  </div>
                </Section>
              )) : <Empty icon="banknote" title="Không có khoản thu hộ" text="Tiền thu khi giao thành công đơn có thu hộ sẽ hiện ở đây." />}
              {c.handovers.length ? (
                <Section title="Phiếu nộp gần đây">
                  <div className="gh-card" data-gh="handovers">
                    {c.handovers.slice(0, 8).map((h) => (
                      <div className="gh-line" key={h.id}>
                        <span>{h.code} · {dmy(h.created_at)}</span><b>{money(h.amount)}</b>
                        <Badge tone={(HV[h.status] || HV.submitted)[0]}>{(HV[h.status] || HV.submitted)[1]}</Badge>
                      </div>
                    ))}
                  </div>
                </Section>
              ) : null}
            </>
          );
        }}
      </Load>
    </Screen>
  );
}
