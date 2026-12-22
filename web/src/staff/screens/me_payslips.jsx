// "Phiếu lương và hợp đồng" trong Tôi (NS-20, NS-04): nhân viên tải PDF phiếu lương (chỉ kỳ đã chốt) và hợp đồng của chính mình.
// Thông báo "phiếu lương tháng MM đã sẵn sàng" (đẩy / trong app) mở thẳng màn này (#me_payslips). Không ghi số tiền trong thông báo.
import { useApi, money } from '../lib.js';
import { Badge, Empty, Item, Load, Screen, Section } from '../ui.js';

export const tab = 'me';

const TYPE = { probation: 'Thử việc', fixed: 'Xác định thời hạn', indefinite: 'Không xác định thời hạn', service: 'Cộng tác viên' };
const ST = { active: ['ok', 'Hiệu lực'], ended: ['warn', 'Đã kết thúc'], terminated: ['bad', 'Đã chấm dứt'] };

export default function MePayslips() {
  const p = useApi('/api/hr/portal');
  return (
    <Screen title="Phiếu lương, hợp đồng" back="me">
      <Load s={p}>
        {(d) => (!d.employee ? <Empty icon="info" title="Chưa liên kết hồ sơ nhân viên" text="Nhờ nhân sự gắn tài khoản của bạn với hồ sơ nhân viên." /> : (
          <>
            <Section title="Phiếu lương (đã chốt kỳ)">
              {(d.payslips || []).length ? (
                <div className="pa-list">
                  {d.payslips.map((s) => <Item key={s.id} icon="receipt" title={'Tháng ' + String(s.month).slice(5, 7) + '/' + String(s.month).slice(0, 4)} sub={'Thực lĩnh ' + money(s.net) + ' · Tải PDF'} href={`/api/hr/payslips/${s.id}/pdf`} />)}
                </div>
              ) : <Empty icon="receipt" title="Chưa có phiếu lương" text="Phiếu lương hiện sau khi kế toán chốt kỳ." />}
            </Section>
            <Section title="Hợp đồng lao động">
              {(d.contracts || []).length ? (
                <div className="pa-list">
                  {d.contracts.map((c) => <Item key={c.id} icon="file-medical" title={c.number || 'Hợp đồng'} sub={`${TYPE[c.type] || c.type} · từ ${c.start_date} · Tải PDF`} right={<Badge tone={ST[c.status]?.[0] || 'muted'}>{ST[c.status]?.[1] || c.status}</Badge>} href={`/api/hr/contracts/${c.id}/pdf`} />)}
                </div>
              ) : <Empty icon="file-medical" title="Chưa có hợp đồng" />}
            </Section>
          </>
        ))}
      </Load>
    </Screen>
  );
}
