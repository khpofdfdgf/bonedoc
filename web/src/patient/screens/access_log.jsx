// Nhật ký "Ai đã xem hồ sơ của tôi": phòng khám nào, ai, mục nào, căn cứ gì, lúc nào.
import { usePapi } from '../lib.js';
import { Screen, Badge, Empty, Load, Icon } from '../ui.jsx';
import { itemsText, localDay, localTime } from '../cs/parts.jsx';

export const tab = 'account';

const ICON = { summary: 'file-medical', full: 'file-medical', emergency: 'alert-triangle', import: 'download' };

export default function AccessLog({ profile }) {
  const st = usePapi(profile ? `/access-log?profile_id=${profile.id}` : null);
  return (
    <Screen title="Ai đã xem hồ sơ của tôi" back="sharing">
      <Load s={st} empty={(d) => !d.items.length} emptyView={<Empty icon="shield" title="Chưa có ai xem" text="Mỗi lần phòng khám khác xem hồ sơ của bạn sẽ được ghi ở đây." />}>
        {(d) => {
          const days = [];
          for (const r of d.items) { const k = localDay(r.at); const g = days.find((x) => x.k === k); if (g) g.rows.push(r); else days.push({ k, rows: [r] }); }
          return (
            <div className="pa-stack">
              {days.map((g) => (
                <section key={g.k}>
                  <h2 className="cs-day">{g.k}</h2>
                  <div className="pa-stack">
                    {g.rows.map((r) => (
                      <div key={r.id} className={'cs-log' + (r.what === 'emergency' ? ' high' : '')}>
                        <div className="pa-row-between">
                          <b><Icon name={ICON[r.what] || 'file-medical'} size={16} /> {r.viewer_clinic}</b>
                          {r.what === 'emergency' ? <Badge tone="bad">Khẩn cấp</Badge> : <Badge tone={r.what === 'full' ? 'warn' : 'info'}>{r.what_label}</Badge>}
                        </div>
                        <span>{r.viewer_role === 'nurse' ? 'Điều dưỡng' : 'Bác sĩ'} {r.viewer_name}{r.source_clinic ? ` xem thông tin từ ${r.source_clinic}` : ''}</span>
                        {itemsText(r.items) ? <small>Gồm: {itemsText(r.items)}</small> : null}
                        <small>{r.basis_label} · {localTime(r.at)}{r.visit_ref ? ` · lượt khám ${r.visit_ref}` : ''}</small>
                        {r.reason && r.what === 'emergency' ? <small>Lý do ghi nhận: {r.reason}</small> : null}
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          );
        }}
      </Load>
    </Screen>
  );
}
