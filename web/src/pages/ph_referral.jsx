// Chuyển tuyến bệnh viện (KT-26). Bác sĩ, lễ tân, quản lý lập phiếu; thống kê chỉ gọi khi vai trò được phép
// (máy chủ chỉ trả thống kê cho quản lý, kế toán, bác sĩ) nên lễ tân không còn gặp thông báo "Không có quyền".
import { api } from '../lib/api.js';
import { useAction } from '../lib/hooks.js';
import { formData } from '../lib/form.js';
import { date } from '../lib/format.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Empty, Field, FormGrid, Icon, Select, Stat, Stats, Table, Tag, Toolbar, promptBox } from '../ui/index.js';
import { useAll } from './pharmacy/common.jsx';

export default function PhReferral() {
  const { hasRole } = useSession();
  const canStats = ['manager', 'accountant', 'doctor'].some(hasRole);
  const st = useAll(['/api/ph/referrals', '/api/ph/partner-options?type=hospital', canStats ? '/api/ph/referrals/stats' : null]);
  return (
    <div data-page="ph_referral">
      <Async state={st}>
        {([list, hosp, stats]) => <Body list={list} hosp={hosp} stats={stats} canStats={canStats} isDoc={hasRole('doctor')} reload={st.reload} />}
      </Async>
    </div>
  );
}

function Body({ list, hosp, stats, canStats, isDoc, reload }) {
  const [create, creating] = useAction(async (f) => api('/api/ph/referrals', 'POST', f), { ok: (r) => 'Đã tạo ' + r.code, after: reload });
  const [act, busy] = useAction(async (fn) => fn(), { after: reload });
  const submit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = formData(form);
    f.patient_id = Number(f.patient_id);
    f.partner_id = Number(f.partner_id);
    if (f.visit_id == null) delete f.visit_id;
    if (await create(f)) form.reset();
  };
  const feedback = async (x) => {
    const t = await promptBox('Phản hồi từ bệnh viện (kết quả điều trị, giấy ra viện):', { required: true, multiline: true });
    if (t) act(() => api(`/api/ph/referrals/${x.id}/feedback`, 'POST', { feedback: t }));
  };
  const cancel = async (x) => {
    const t = await promptBox('Lý do hủy:', { required: true });
    if (t) act(() => api(`/api/ph/referrals/${x.id}/cancel`, 'POST', { reason: t }));
  };
  return (
    <>
      {stats
        ? (
          <Stats>
            <Stat label="Ca chuyển tuyến" value={stats.total} />
            {stats.by_partner.slice(0, 3).map((x) => <Stat key={x.partner_id ?? x.partner_name} label={x.partner_name} value={x.cases} />)}
          </Stats>
        )
        : !canStats && <p className="muted">Thống kê chuyển tuyến chỉ dành cho bác sĩ và quản lý.</p>}
      <form className="card" onSubmit={submit}>
        <h3>Lập phiếu chuyển tuyến</h3>
        <FormGrid>
          <Field label="Mã bệnh nhân"><input name="patient_id" type="number" required /></Field>
          <Field label="Mã lượt khám (không bắt buộc)"><input name="visit_id" type="number" /></Field>
          <Field label="Bệnh viện/cơ sở nhận"><Select name="partner_id" options={hosp.map((p) => [p.id, p.name])} /></Field>
          <Field label="Chẩn đoán"><input name="diagnosis" required /></Field>
          <Field label="Lý do chuyển"><input name="reason" required /></Field>
          <Field label="Tóm tắt bệnh án"><textarea name="summary" rows={2} /></Field>
        </FormGrid>
        <label><input type="checkbox" name="consent" /> Bệnh nhân đồng ý chia sẻ hồ sơ cho cơ sở nhận</label>
        <Toolbar style={{ margin: '10px 0 0' }}><Button variant="pri" type="submit" icon="route" busy={creating}>Tạo phiếu</Button></Toolbar>
      </form>
      <Card title="Phiếu chuyển tuyến">
        <Table rows={list} empty={<Empty text="Chưa có phiếu chuyển tuyến" icon="route" />} columns={[
          { key: 'code', label: 'Số' },
          { key: 'patient_name', label: 'Bệnh nhân' },
          { key: 'partner_name', label: 'Chuyển đến' },
          { key: 'diagnosis', label: 'Chẩn đoán' },
          { key: 'referred_at', label: 'Ngày', render: (x) => date(x.referred_at) },
          { key: 'feedback', label: 'Phản hồi', render: (x) => x.feedback || <span className="muted">Chưa có</span> },
          { key: 'act', label: '', className: 'actions', render: (x) => (
            <>
              <a href={`/api/ph/referrals/${x.id}/print`} download><button type="button" className="ghost"><Icon name="printer" size={16} /> Giấy chuyển tuyến</button></a>
              {x.status === 'active'
                ? (
                  <>
                    <Button variant="ghost" disabled={busy} onClick={() => feedback(x)}>Phản hồi</Button>
                    {isDoc && <Button variant="ghost" className="danger" disabled={busy} onClick={() => cancel(x)}>Hủy</Button>}
                  </>
                )
                : <Tag tone="bad">Đã hủy</Tag>}
            </>
          ) },
        ]} />
      </Card>
    </>
  );
}
