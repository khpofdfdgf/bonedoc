// Quản lý: cảnh báo (kết quả nguy kịch chưa ai xác nhận, kho thuốc, chứng chỉ hết hạn, quản trị, kiosk, truy cập khẩn cấp, bảo trì). Bấm để mở đúng trang bản đầy đủ.
import { useApi, href } from '../lib.js';
import { Screen, Section, Load, Item, Badge, Empty } from '../ui.js';
import { useLive, ago, desktopHref, SEV_TONE, SEV_LABEL, SEV_ICON } from '../ql/common.jsx';

export const roles = ['owner', 'admin', 'manager'];

export default function QlAlerts() {
  const st = useApi('/api/m/ql/alerts');
  useLive(st.reload, 30000);
  return (
    <Screen title="Cảnh báo">
      <Load s={st} empty={(d) => !d.items.length}
        emptyView={<Empty icon="circle-check" title="Không có cảnh báo" text="Khi có việc cần chú ý (kết quả nguy kịch chưa xác nhận, thuốc hết hạn, chứng chỉ sắp hết hạn...) sẽ hiện ở đây." />}>
        {(d) => (
          <div className="pa-stack" data-role="ql-alerts">
            {['high', 'warn', 'info'].map((sev) => {
              const rows = d.items.filter((x) => x.severity === sev);
              if (!rows.length) return null;
              return (
                <Section key={sev} title={`${SEV_LABEL[sev]} (${rows.length})`}>
                  <div className="pa-list">
                    {rows.map((x) => {
                      const link = x.app ? { href: x.app } : x.desktop ? { href: desktopHref(x.desktop) } : {};
                      return (
                        <Item key={x.key} icon={SEV_ICON[sev]} title={x.title} sub={[x.sub, x.hint].filter(Boolean).join(' · ')}
                          right={<span className="ql-r"><Badge tone={SEV_TONE[sev]}>{SEV_LABEL[sev]}</Badge><small>{ago(x.at)}</small></span>} {...link} />
                      );
                    })}
                  </div>
                </Section>
              );
            })}
            <p className="pa-muted ql-small">Chỉ hiện cảnh báo thuộc quyền và khu vực của bạn. Bấm vào cảnh báo để mở trang xử lý ở bản đầy đủ. <a href={href('ql_approvals')}>Xem việc chờ duyệt</a></p>
          </div>
        )}
      </Load>
    </Screen>
  );
}
