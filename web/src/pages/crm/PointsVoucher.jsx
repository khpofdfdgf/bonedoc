// CRM - Đổi điểm lấy voucher (tab Khuyến mãi và voucher): quản lý bật cho người bệnh tự đổi điểm tích lũy thành voucher trong app. Mặc định TẮT.
// Máy chủ: modules/crm/wallet.js. Voucher đổi được gắn riêng cho khách, dùng một lần; thu ngân quẹt mã như voucher thường.
import { api } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { money } from '../../lib/format.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { Async, Button, Card, Field, FormGrid, Muted } from '../../ui/index.js';

export default function PointsVoucher({ isMgr }) {
  const st = useApi('/api/crm/points-voucher-config');
  const [save, busy] = useAction(async (e) => {
    const b = formData(e.currentTarget);
    return api('/api/crm/points-voucher-config', 'PUT', { enabled: !!b.enabled, step_points: b.step_points, step_vnd: b.step_vnd, min_points: b.min_points, voucher_days: b.voucher_days });
  }, { ok: 'Đã lưu cài đặt đổi điểm', after: st.reload });
  return (
    <Card title="Đổi điểm lấy voucher (app người bệnh)" icon="coins" id="points-voucher">
      <Async state={st}>{(c) => (
        <form id="points-voucher-form" onSubmit={(e) => { e.preventDefault(); save(e); }}>
          <label className="inline"><input type="checkbox" name="enabled" defaultChecked={c.enabled} disabled={!isMgr} /> Cho người bệnh đổi điểm lấy voucher trong app</label>
          <FormGrid>
            <Field label="Số điểm mỗi bậc đổi"><input name="step_points" type="number" min="1" required defaultValue={c.step_points} disabled={!isMgr} /></Field>
            <Field label="Mỗi bậc được giảm (đ)"><input name="step_vnd" type="number" min="1000" step="1000" required defaultValue={c.step_vnd} disabled={!isMgr} /></Field>
            <Field label="Số điểm tối thiểu mỗi lần đổi"><input name="min_points" type="number" min="1" required defaultValue={c.min_points} disabled={!isMgr} /></Field>
            <Field label="Hạn voucher (ngày)"><input name="voucher_days" type="number" min="7" max="365" required defaultValue={c.voucher_days} disabled={!isMgr} /></Field>
          </FormGrid>
          <Muted>
            {c.earn_note}. Đổi {c.step_points} điểm được {money(c.step_vnd)}: đặt mức này thấp hơn số tiền khách đã chi để tích điểm (1 điểm = 10.000đ chi tiêu), nếu không là hoàn tiền quá mức.
            Voucher đổi được chỉ dùng cho đúng khách, một lần; điểm trừ ngay khi đổi và không hoàn lại. Đã đổi: {c.issued} voucher ({money(c.issued_vnd)}).
          </Muted>
          {isMgr ? <Button variant="pri" type="submit" icon="save" busy={busy}>Lưu cài đặt</Button> : <Muted>Chỉ quản lý đổi được cài đặt.</Muted>}
        </form>
      )}</Async>
    </Card>
  );
}
