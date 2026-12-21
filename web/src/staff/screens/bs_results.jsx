// Bác sĩ: kết quả nguy kịch cần xác nhận "đã biết" + kết quả mới của bệnh nhân tôi chỉ định.
import { useMemo, useState } from 'react';
import { useApi, href, dmy, today, addDays } from '../lib.js';
import { Screen, Section, Load, Item, Btn, Badge, Empty, Card } from '../ui.js';
import AckSheet from '../bs/AckSheet.jsx';
import { useLive, dmyHm } from '../bs/common.jsx';

export const roles = ['doctor'];

const CAT = { lab: 'Xét nghiệm', imaging: 'CĐHA' };

export default function BsResults({ me }) {
  const alerts = useApi('/api/clinical/lab/alerts');
  const orders = useApi('/api/clinical/orders?status=done');
  const pub = useApi('/api/pa-records/results?days=14');
  const [ackFor, setAckFor] = useState(null);
  const [queued, setQueued] = useState(() => new Set());
  const reload = () => { alerts.reload(); orders.reload(); pub.reload(); };
  useLive(reload, 20000);

  const state = useMemo(() => {
    const m = new Map();
    for (const x of pub.data?.items || []) m.set(`${x.kind}:${x.id}`, x);
    return m;
  }, [pub.data]);
  const since = addDays(today(), -7);
  const mine = (orders.data || []).filter((o) => o.ordered_by === me.user.id && ['lab', 'imaging'].includes(o.category) && String(o.result_at || '').slice(0, 10) >= since)
    .sort((a, b) => String(b.result_at).localeCompare(String(a.result_at))).slice(0, 40);

  return (
    <Screen title="Kết quả">
      <div className="pa-stack">
        <Section title="Nguy kịch cần xác nhận">
          <Load s={alerts}>
            {(rows) => {
              const open = rows.filter((a) => !a.ack_at);
              const done = rows.filter((a) => a.ack_at).slice(0, 5);
              return (
                <div className="pa-stack">
                  {open.length ? open.map((a) => (
                    <Card key={a.id} tone="bad" data-role="bs-alert">
                      <p className="bs-msg">{a.message}</p>
                      <p className="pa-muted">{dmyHm(a.created_at)}</p>
                      <div className="bs-acts">
                        {a.visit_service_id ? <a className="pa-btn k-secondary" href={href('bs_result', { id: a.visit_service_id })}>Xem kết quả</a> : null}
                        {queued.has(a.id) ? <Badge tone="warn">Chờ gửi khi có mạng</Badge> : <Btn icon="check" onClick={() => setAckFor(a)}>Đã biết</Btn>}
                      </div>
                    </Card>
                  )) : <Empty icon="circle-check" title="Không có kết quả nguy kịch chờ xác nhận" />}
                  {done.length ? (
                    <details className="pa-muted">
                      <summary>Đã xác nhận gần đây ({done.length})</summary>
                      <div className="pa-list">{done.map((a) => <Item key={a.id} title={a.message} sub={`Đã biết ${dmyHm(a.ack_at)}${a.ack_note ? ' · ' + a.ack_note : ''}`} />)}</div>
                    </details>
                  ) : null}
                </div>
              );
            }}
          </Load>
        </Section>
        <Section title="Kết quả mới (7 ngày)">
          <Load s={orders} empty={() => !mine.length} emptyView={<Empty icon="flask" title="Chưa có kết quả mới" text="Kết quả của các chỉ định do bạn ghi sẽ hiện ở đây." />}>
            {() => (
              <div className="pa-list" data-role="bs-new-results">
                {mine.map((o) => {
                  const pb = state.get(`${o.category}:${o.id}`);
                  return (
                    <Item key={o.id} href={href('bs_result', { id: o.id })} icon={o.category === 'imaging' ? 'scan' : 'flask'} title={o.service_name}
                      sub={<>{o.full_name} · {dmy(o.result_at)}<br /><Badge tone="muted">{CAT[o.category]}</Badge>{pb && pb.state !== 'visible' ? <> <Badge tone={pb.critical ? 'bad' : 'warn'}>{pb.state_label}</Badge></> : null}</>} />
                  );
                })}
              </div>
            )}
          </Load>
        </Section>
      </div>
      <AckSheet alert={ackFor} onClose={() => setAckFor(null)}
        onDone={(a, wasQueued) => { if (wasQueued) setQueued((s) => new Set(s).add(a.id)); else reload(); }} />
    </Screen>
  );
}
