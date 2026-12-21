// Thẻ trang chủ: thuốc cần uống hôm nay. Không hiện khi không có lời nhắc nào.
import { Icon } from '../ui.jsx';
import { DoseRow, Progress, useDoses } from '../th/parts.jsx';

export const order = 15;

export default function MedsToday({ profile }) {
  const { st, doses, total, taken, toggle, busy } = useDoses(profile?.id);
  if (!total || st.error) return null;
  const next = doses.filter((d) => !d.taken).slice(0, 3);
  return (
    <section className="pa-sec" aria-label="Thuốc hôm nay">
      <div className="pa-sec-head"><h2>Thuốc hôm nay</h2><a href="#meds" className="pa-btn k-ghost">{taken}/{total} liều</a></div>
      <Progress taken={taken} total={total} />
      {next.length ? (
        <div className="th-doses">{next.map((d) => <DoseRow key={`${d.reminder_id}|${d.time}`} d={d} onToggle={toggle} busy={busy === `${d.reminder_id}|${d.time}`} />)}</div>
      ) : <div className="pa-card"><Icon name="circle-check" size={18} /> Bạn đã uống đủ thuốc hôm nay.</div>}
    </section>
  );
}
