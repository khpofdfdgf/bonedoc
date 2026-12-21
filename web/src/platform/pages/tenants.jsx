// Phòng khám: danh sách, tạo mới (+ chủ), chi tiết #tenant/<MÃ>.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { Async, Button, Card, Empty, Field, FormGrid, Icon, Select, Table, Tag, Toolbar, Muted } from '../../ui/index.js';
import { go } from '../ctx.js';
import { StatusTag } from '../common.jsx';
import TenantDetail from '../tenant/Detail.jsx';

const lim = (n, l) => `${n ?? '-'}${l == null ? ' / ∞' : ' / ' + l}`;

export default function Tenants({ params }) {
  if (params?.code) return <TenantDetail code={params.code} />;
  return <TenantList />;
}

function TenantList() {
  const list = useApi('/api/platform/tenants?usage=1');
  const plans = useApi('/api/platform/plans');
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState(null);

  const [create, busy] = useAction(async (e) => {
    const r = await api('/api/platform/tenants', 'POST', formData(e.currentTarget));
    setCreated(r); setCreating(false); list.reload();
    return r;
  }, { ok: 'Đã tạo phòng khám' });

  const filter = (rows) => rows.filter((t) => !q || (t.code + ' ' + t.name + ' ' + (t.usage?.owner?.username || '')).toLowerCase().includes(q.toLowerCase()));
  const cols = [
    { key: 'code', label: 'Mã', render: (t) => <b>{t.code}</b> },
    { key: 'name', label: 'Phòng khám' },
    { key: 'status', label: 'Trạng thái', render: (t) => <StatusTag status={t.status} /> },
    { key: 'plan', label: 'Gói', render: (t) => t.info.plan_name },
    { key: 'users', label: 'Tài khoản', num: true, render: (t) => (t.usage ? lim(t.usage.users, t.info.limits.users) : '-') },
    { key: 'regions', label: 'Khu vực', num: true, render: (t) => (t.usage ? lim(t.usage.regions, t.info.limits.regions) : '-') },
    { key: 'partners', label: 'Đối tác', num: true, render: (t) => (t.usage ? lim(t.usage.partners, t.info.limits.partners) : '-') },
    { key: 'owner', label: 'Chủ', render: (t) => (t.usage?.owner
      ? <>{t.usage.owner.username} {t.usage.owner.totp_enabled ? <Tag tone="ok">2FA</Tag> : <Tag tone="warn">Chưa 2FA</Tag>}</>
      : <span className="muted">Chưa có chủ</span>) },
    { key: 'end', label: 'Hết hạn', render: (t) => (t.plan_code === 'trial' ? t.trial_ends_at : t.period_end) || '' },
    { key: 'act', label: '', render: (t) => <Button variant="ghost" icon="chevron-right" data-code={t.code} onClick={() => go('tenant', t.code)}>Chi tiết</Button> },
  ];

  return (
    <>
      <Toolbar>
        <input id="tq" type="search" placeholder="Tìm mã, tên, tài khoản chủ" aria-label="Tìm phòng khám" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="grow" />
        <Button variant="pri" icon="plus" id="tnew" onClick={() => { setCreating((c) => !c); setCreated(null); }}>Tạo phòng khám</Button>
      </Toolbar>
      {creating && (
        <form className="card" id="nf" onSubmit={(e) => { e.preventDefault(); create(e); }}>
          <h3>Tạo phòng khám mới</h3>
          <FormGrid>
            <Field label="Mã phòng khám (3-12 ký tự, chữ in hoa/số)"><input name="code" required pattern="[A-Z0-9]{3,12}" placeholder="PK002" /></Field>
            <Field label="Tên phòng khám"><input name="name" required /></Field>
            <Field label="Gói"><Select name="plan_code" options={(plans.data || []).filter((p) => p.active).map((p) => [p.code, p.name])} /></Field>
            <Field label="Tên đăng nhập của chủ"><input name="owner_username" required defaultValue="chu_pk" /></Field>
            <Field label="Họ tên chủ"><input name="owner_full_name" /></Field>
            <Field label="Email liên hệ"><input name="contact_email" type="email" /></Field>
            <Field label="Điện thoại"><input name="contact_phone" /></Field>
            <Field label="Mã số thuế"><input name="tax_code" /></Field>
            <Field label="Địa chỉ"><input name="address" /></Field>
          </FormGrid>
          <Muted>Mật khẩu tạm của chủ chỉ hiện một lần sau khi tạo; chủ phải đổi mật khẩu khi đăng nhập lần đầu.</Muted>
          <Button variant="pri" type="submit" icon="check" busy={busy}>Tạo</Button>
        </form>
      )}
      {created && (
        <Card title={`Đã tạo phòng khám ${created.code}`} icon="circle-check">
          <div className="secret-box" role="alert">
            Tài khoản chủ: <b>{created.owner.username}</b><br />Mật khẩu tạm: <code>{created.owner.temp_password}</code><br />
            <span className="muted">Mật khẩu chỉ hiện một lần. Chuyển cho chủ qua kênh an toàn; hệ thống không lưu bản rõ.</span>
          </div>
          <Button variant="ghost" icon="x" id="cl" onClick={() => setCreated(null)}>Đóng</Button>
        </Card>
      )}
      <div className="card" id="tlist">
        <Async state={list}>{(rows) => <Table rows={filter(rows)} rowKey="code" columns={cols} empty={<Empty text="Không có phòng khám nào" icon="building" />} />}</Async>
      </div>
    </>
  );
}
