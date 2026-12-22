// "Phiếu lương và hợp đồng" trong Tôi (NS-20, NS-04): nhân viên tải PDF phiếu lương (chỉ kỳ đã chốt) và hợp đồng của chính mình.
// Thông báo "phiếu lương tháng MM đã sẵn sàng" (đẩy / trong app) mở thẳng màn này (#me_payslips). Không ghi số tiền trong thông báo.
import { useState } from 'react';
import { useApi, money } from '../lib.js';
import { Badge, Btn, Empty, Field, Item, Load, Screen, Section, Sheet } from '../ui.js';
import { PW_RULE, downloadProtectedPdf, passwordError } from '../../pages/hr-pay/pdfPassword.js';

export const tab = 'me';

const TYPE = { probation: 'Thử việc', fixed: 'Xác định thời hạn', indefinite: 'Không xác định thời hạn', service: 'Cộng tác viên' };
const ST = { active: ['ok', 'Hiệu lực'], ended: ['warn', 'Đã kết thúc'], terminated: ['bad', 'Đã chấm dứt'] };

export default function MePayslips() {
  const p = useApi('/api/hr/portal');
  const [pick, setPick] = useState(null);
  return (
    <Screen title="Phiếu lương, hợp đồng" back="me">
      <Load s={p}>
        {(d) => (!d.employee ? <Empty icon="info" title="Chưa liên kết hồ sơ nhân viên" text="Nhờ nhân sự gắn tài khoản của bạn với hồ sơ nhân viên." /> : (
          <>
            <Section title="Phiếu lương (đã chốt kỳ)">
              {(d.payslips || []).length ? (
                <div className="pa-list">
                  {d.payslips.map((s) => {
                    const m = String(s.month).slice(5, 7) + '/' + String(s.month).slice(0, 4);
                    return (
                      <div key={s.id}>
                        <Item icon="receipt" title={'Tháng ' + m} sub={'Thực lĩnh ' + money(s.net) + ' · Tải PDF'} href={`/api/hr/payslips/${s.id}/pdf`} />
                        <Item icon="lock" title={'Tháng ' + m + ': PDF có mật khẩu'} sub="Đặt mật khẩu riêng để mở tệp" onClick={() => setPick({ id: s.id, month: m })} />
                      </div>
                    );
                  })}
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
      {pick && <PasswordSheet slip={pick} onClose={() => setPick(null)} />}
    </Screen>
  );
}

// B-8: hộp nhập mật khẩu hai lần; mật khẩu gửi bằng POST, không lưu ở đâu.
function PasswordSheet({ slip, onClose }) {
  const [pw, setPw] = useState(''), [again, setAgain] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const go = async () => {
    const bad = passwordError(pw, again);
    if (bad) { setErr(bad); return; }
    setBusy(true);
    try { await downloadProtectedPdf(slip.id, pw); onClose(); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <Sheet open title={'PDF có mật khẩu, tháng ' + slip.month} onClose={onClose}
      footer={<><Btn kind="secondary" onClick={onClose}>Đóng</Btn><Btn busy={busy} onClick={go}>Tải PDF</Btn></>}>
      <p>Đặt mật khẩu để mở tệp PDF. {PW_RULE} Mật khẩu không được lưu.</p>
      <Field label="Mật khẩu" error={err || undefined}>
        <input className="pa-input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
      </Field>
      <Field label="Nhập lại mật khẩu">
        <input className="pa-input" type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
      </Field>
    </Sheet>
  );
}
