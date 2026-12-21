// Quản lý: số liệu hôm nay trong một màn hình (lượt khám, chờ khám, lịch hẹn, doanh thu), việc chờ duyệt và cảnh báo. Tự làm mới mỗi 60 giây.
import { useEffect } from 'react';
import { useApi, useStored, href, money, num, qs, today, addDays, dmy } from '../lib.js';
import { Screen, Section, Card, Load, Item, Badge, Empty, Chips } from '../ui.js';
import { useLive } from '../ql/common.jsx';

export const roles = ['owner', 'admin', 'manager'];

const delta = (a, b) => {
  if (!b) return a ? { text: 'mới', tone: 'info' } : null;
  const p = Math.round(((a - b) / b) * 100);
  return { text: (p > 0 ? '+' : '') + p + '%', tone: p >= 0 ? 'ok' : 'warn' };
};

function Trend({ rows }) {
  const t = today(), days = Array.from({ length: 7 }, (_, i) => addDays(t, i - 6));
  const by = Object.fromEntries(rows.map((r) => [r.day, r.total]));
  const vals = days.map((d) => by[d] || 0), max = Math.max(...vals, 1);
  return (
    <div className="ql-bars" role="img" aria-label={'Doanh thu 7 ngày: ' + days.map((d, i) => `${dmy(d).slice(0, 5)} ${money(vals[i])}`).join(', ')}>
      {days.map((d, i) => (
        <span key={d} className={'ql-bar' + (i === 6 ? ' on' : '')}><i style={{ height: Math.max(4, Math.round((vals[i] / max) * 100)) + '%' }} /><small>{dmy(d).slice(0, 2)}</small></span>
      ))}
    </div>
  );
}

export default function QlToday() {
  const [branch, setBranch] = useStored('ql.branch', '');
  const st = useApi('/api/m/ql/today' + qs({ branch_id: branch }));
  const cnt = useApi('/api/m/ql/approvals/count');
  const al = useApi('/api/m/ql/alerts');
  useLive(() => { st.reload(); cnt.reload(); al.reload(); }, 60000);
  // chi nhánh đã lưu không còn trong phạm vi (đổi quyền): quay về "tất cả"
  useEffect(() => { if (branch && st.error?.status === 403) setBranch(''); }, [branch, st.error, setBranch]);

  return (
    <Screen title="Hôm nay">
      <Load s={st}>
        {(d) => (
          <div className="pa-stack" data-role="ql-today">
            {d.branches.length > 1 && (
              <Chips label="Chi nhánh" value={branch === '' || branch == null ? '' : Number(branch)} onChange={(v) => setBranch(v)}
                options={[{ value: '', label: 'Tất cả' }, ...d.branches.map((b) => ({ value: b.id, label: b.name }))]} />
            )}
            {d.scope === 'system' ? (
              <Empty icon="shield" title="Không có số liệu khám bệnh" text="Tài khoản quản trị khu vực chỉ xem thông tin hệ thống. Số liệu khám bệnh và doanh thu dành cho quản lý và chủ phòng khám." />
            ) : (
              <>
                {d.visits && (
                  <div className="pa-grid2">
                    <Card><div className="ql-kpi"><span className="ql-lb">Lượt khám</span><b className="ql-n" data-role="ql-visits">{num(d.visits.total)}</b>
                      <span className="ql-sub">Hôm qua {num(d.visits.yesterday)} {delta(d.visits.total, d.visits.yesterday) && <Badge tone={delta(d.visits.total, d.visits.yesterday).tone}>{delta(d.visits.total, d.visits.yesterday).text}</Badge>}</span></div></Card>
                    <Card tone={d.visits.waiting_now ? 'warn' : undefined}><div className="ql-kpi"><span className="ql-lb">Đang chờ khám</span><b className="ql-n" data-role="ql-waiting">{num(d.visits.waiting_now)}</b>
                      <span className="ql-sub">{d.visits.wait_avg_min != null ? `Chờ TB ${d.visits.wait_avg_min} phút, lâu nhất ${d.visits.wait_max_min} phút` : 'Không có ai chờ'}</span></div></Card>
                    <Card><div className="ql-kpi"><span className="ql-lb">Đang khám</span><b className="ql-n">{num(d.visits.by_status.examining)}</b><span className="ql-sub">Đã xong {num(d.visits.by_status.done)}</span></div></Card>
                    <Card><div className="ql-kpi"><span className="ql-lb">Chờ khám → vào khám</span><b className="ql-n">{d.visits.served_wait_avg_min != null ? d.visits.served_wait_avg_min : '-'}<small> phút</small></b><span className="ql-sub">Trung bình hôm nay</span></div></Card>
                  </div>
                )}
                {d.appointments && (
                  <Card><div className="ql-kpi"><span className="ql-lb">Lịch hẹn hôm nay</span><b className="ql-n" data-role="ql-appts">{num(d.appointments.total)}</b>
                    <span className="ql-sub">{d.appointments.pending ? <Badge tone="warn">{d.appointments.pending} chờ xác nhận</Badge> : null} Đã đến {d.appointments.arrived} · Xong {d.appointments.done}{d.appointments.no_show ? ` · Vắng ${d.appointments.no_show}` : ''}</span></div></Card>
                )}
                {d.revenue && (
                  <Card><div className="ql-kpi"><span className="ql-lb">Doanh thu hôm nay</span><b className="ql-n" data-role="ql-revenue">{money(d.revenue.today)}</b>
                    <span className="ql-sub">{num(d.revenue.receipts_today)} phiếu thu · Hôm qua {money(d.revenue.yesterday)} {delta(d.revenue.today, d.revenue.yesterday) && <Badge tone={delta(d.revenue.today, d.revenue.yesterday).tone}>{delta(d.revenue.today, d.revenue.yesterday).text}</Badge>}</span>
                    <Trend rows={d.revenue.trend} /></div></Card>
                )}
                {!d.visits && !d.revenue && <Empty icon="chart" title="Chưa có số liệu" text="Tài khoản này chưa được xem số liệu khám bệnh hoặc doanh thu." />}
              </>
            )}
            <Section title="Cần bạn xử lý">
              <div className="pa-list">
                <Item icon="check" title="Việc chờ duyệt" href={href('ql_approvals')} right={cnt.data ? <Badge tone={cnt.data.count ? 'warn' : 'ok'}>{cnt.data.count}</Badge> : null} />
                <Item icon="alert-triangle" title="Cảnh báo" href={href('ql_alerts')} right={al.data ? <Badge tone={al.data.high ? 'bad' : al.data.items.length ? 'warn' : 'ok'}>{al.data.items.length}</Badge> : null}
                  sub={al.data?.high ? `${al.data.high} cảnh báo khẩn` : undefined} />
              </div>
            </Section>
          </div>
        )}
      </Load>
    </Screen>
  );
}
