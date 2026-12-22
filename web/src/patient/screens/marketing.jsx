// Tin khuyến mãi: liệt kê các phòng khám đã liên kết và nút ngừng nhận tin khuyến mãi của từng phòng khám (cả trong app, SMS, email, Zalo).
// Bật lại chỉ làm được ở phòng khám (cần đồng ý có ghi nhận). Máy chủ: GET /api/patient/marketing, POST /api/patient/marketing/optout.
import { papi, toast, usePapi } from '../lib.js';
import { Badge, Btn, Empty, Item, Load, Screen, ask } from '../ui.jsx';
import '../lk/lk.css';

export const tab = 'account';

// Dùng chung với màn Thông báo: hỏi lại rồi ngừng nhận tin khuyến mãi của một phòng khám. Trả true nếu đã ngừng.
export async function optoutPromo(tenantCode, tenantName) {
  if (!(await ask(`Ngừng nhận tin khuyến mãi từ ${tenantName || 'phòng khám này'}? Bạn vẫn nhận nhắc lịch, mã nhận thuốc và thông báo khám bệnh. Muốn nhận lại, hãy báo phòng khám.`, { ok: 'Ngừng nhận', danger: true, title: 'Ngừng tin khuyến mãi' }))) return false;
  try { await papi('/marketing/optout', 'POST', { tenant_code: tenantCode }); toast('Đã ngừng nhận tin khuyến mãi'); return true; } catch { return false; }   // papi đã báo lỗi
}

export default function Marketing() {
  const st = usePapi('/marketing');
  return (
    <Screen title="Tin khuyến mãi" back="account">
      <p className="lk-hint">Phòng khám chỉ gửi tin khuyến mãi khi bạn đã đồng ý. Bạn có thể ngừng nhận bất cứ lúc nào ở đây. Bật lại chỉ làm được tại phòng khám (báo nhân viên để ghi nhận đồng ý của bạn).</p>
      <Load s={st} empty={(d) => !d.items.length} emptyView={<Empty icon="megaphone" title="Chưa có phòng khám gửi tin khuyến mãi" text="Khi bạn liên kết phòng khám có dùng tin khuyến mãi, phòng khám đó sẽ hiện ở đây." />}>
        {(d) => (
          <div className="pa-list">
            {d.items.map((c) => (
              <Item key={c.tenant_code} icon="megaphone" title={c.tenant_name} sub={c.consent ? 'Đang nhận tin khuyến mãi' : 'Không nhận tin khuyến mãi'}
                right={c.consent ? <Btn kind="secondary" onClick={async () => { if (await optoutPromo(c.tenant_code, c.tenant_name)) st.reload(); }}>Ngừng nhận</Btn> : <Badge tone="info">Đã ngừng</Badge>} />
            ))}
          </div>
        )}
      </Load>
    </Screen>
  );
}