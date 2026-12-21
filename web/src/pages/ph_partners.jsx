// Đối tác: danh sách đối tác (bảo hiểm, xét nghiệm, bệnh viện...), hợp đồng, hợp đồng sắp hết hạn, lịch sử phiên bản.
// Quản lý và kế toán được thêm/sửa; lễ tân chỉ xem.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { useAction } from '../lib/hooks.js';
import { formData } from '../lib/form.js';
import { date } from '../lib/format.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Empty, Field, FormGrid, Select, Stat, Stats, Table, Tag, Toolbar, promptBox } from '../ui/index.js';
import { useAll } from './pharmacy/common.jsx';
import { CONTRACT_ST, TYPES } from './pharmacy/partners.jsx';

export default function PhPartners() {
  const { hasRole } = useSession();
  const canEdit = hasRole('manager') || hasRole('accountant');
  const st = useAll(['/api/ph/partners', '/api/ph/contracts', '/api/ph/contracts/expiring']);
  return (
    <div data-page="ph_partners">
      <Async state={st}>{([partners, contracts, expiring]) => <Body partners={partners} contracts={contracts} expiring={expiring} canEdit={canEdit} reload={st.reload} />}</Async>
    </div>
  );
}

function Body({ partners, contracts, expiring, canEdit, reload }) {
  const [filter, setFilter] = useState({ q: '', type: '' });
  const [form, setForm] = useState(null); // 'partner' | 'contract' | null
  const [detail, setDetail] = useState(null); // chi tiết đối tác
  const [versions, setVersions] = useState(null); // lịch sử phiên bản hợp đồng
  const [act, busy] = useAction(async (fn) => fn(), { after: reload });
  const [view] = useAction(async (id) => api('/api/ph/partners/' + id), { after: setDetail });
  const [ver] = useAction(async (id) => api(`/api/ph/contracts/${id}/versions`), { after: setVersions });

  const shown = partners.filter((p) => (!filter.q || (p.name + ' ' + p.code).toLowerCase().includes(filter.q.toLowerCase())) && (!filter.type || p.types.includes(filter.type)));
  const apply = (e) => { e.preventDefault(); setFilter(formData(e.currentTarget)); };
  const toggleForm = (k) => setForm((f) => (f === k ? null : k));

  const savePartner = async (e) => {
    e.preventDefault();
    if (await act(() => api('/api/ph/partners', 'POST', formData(e.currentTarget)))) setForm(null);
  };
  const saveContract = async (e) => {
    e.preventDefault();
    const f = formData(e.currentTarget);
    f.partner_id = Number(f.partner_id);
    if (await act(() => api('/api/ph/contracts', 'POST', f))) setForm(null);
  };
  const terminate = async (c) => {
    const reason = await promptBox('Lý do chấm dứt hợp đồng:', { required: true });
    if (reason) act(() => api(`/api/ph/contracts/${c.id}/terminate`, 'POST', { reason }));
  };

  return (
    <>
      <Stats>
        <Stat label="Đối tác" value={partners.filter((p) => p.active).length} />
        <Stat label="Hợp đồng hiệu lực" value={contracts.filter((c) => c.status === 'active').length} />
        <Stat label="Sắp hết hạn" value={expiring.length} />
      </Stats>
      {expiring.length > 0 && (
        <Card title="Hợp đồng sắp hết hạn" icon="alert-triangle">
          {expiring.map((c) => <p key={c.id ?? c.contract_no}>{c.contract_no} · {c.partner_name} · còn <Tag tone={c.days_left <= 7 ? 'bad' : 'warn'}>{c.days_left} ngày</Tag></p>)}
        </Card>
      )}
      <form className="toolbar" onSubmit={apply}>
        <input name="q" className="grow" placeholder="Tìm đối tác theo tên hoặc mã" aria-label="Tìm đối tác" defaultValue={filter.q} />
        <Select name="type" placeholder="Mọi loại" options={TYPES} defaultValue={filter.type} aria-label="Loại đối tác" />
        <Button type="submit" icon="search">Lọc</Button>
        {canEdit && <Button variant="pri" icon="plus" onClick={() => toggleForm('partner')}>Thêm đối tác</Button>}
        {canEdit && <Button icon="plus" onClick={() => toggleForm('contract')}>Thêm hợp đồng</Button>}
      </form>

      {form === 'partner' && (
        <form className="card" onSubmit={savePartner}>
          <h3>Thêm đối tác</h3>
          <FormGrid>
            <Field label="Tên"><input name="name" required /></Field>
            <Field label="Loại (giữ Ctrl để chọn nhiều)"><Select name="types" multiple size={4} options={TYPES} /></Field>
            <Field label="Mã số thuế"><input name="tax_code" /></Field>
            <Field label="Người liên hệ"><input name="contact" /></Field>
            <Field label="Điện thoại"><input name="phone" /></Field>
            <Field label="Tài khoản ngân hàng"><input name="bank_account" /></Field>
          </FormGrid>
          <Toolbar style={{ margin: '10px 0 0' }}><Button variant="pri" type="submit" icon="save" busy={busy}>Lưu</Button></Toolbar>
        </form>
      )}
      {form === 'contract' && (
        <form className="card" onSubmit={saveContract}>
          <h3>Thêm hợp đồng</h3>
          <FormGrid>
            <Field label="Đối tác"><Select name="partner_id" options={partners.filter((p) => p.active).map((p) => [p.id, p.name])} /></Field>
            <Field label="Số hợp đồng"><input name="contract_no" required /></Field>
            <Field label="Từ ngày"><input name="start_date" type="date" required /></Field>
            <Field label="Đến ngày"><input name="end_date" type="date" required /></Field>
            <Field label="Phạm vi"><input name="scope" /></Field>
            <Field label="Hoa hồng (%)"><input name="commission_pct" type="number" step="any" min="0" max="100" defaultValue={0} /></Field>
          </FormGrid>
          <Toolbar style={{ margin: '10px 0 0' }}><Button variant="pri" type="submit" icon="save" busy={busy}>Lưu</Button></Toolbar>
        </form>
      )}

      <Card title="Đối tác">
        <Table rows={shown} empty={<Empty text="Chưa có đối tác phù hợp" icon="handshake" />} columns={[
          { key: 'code', label: 'Mã' },
          { key: 'name', label: 'Tên' },
          { key: 'types', label: 'Loại', render: (p) => p.types.map((t) => <Tag key={t}>{TYPES[t] || t}</Tag>) },
          { key: 'contact', label: 'Liên hệ', render: (p) => `${p.contact || ''} ${p.phone || ''}` },
          { key: 'active', label: 'Trạng thái', render: (p) => <Tag tone={p.active ? 'ok' : 'bad'}>{p.active ? 'Hợp tác' : 'Ngừng'}</Tag> },
          { key: 'act', label: '', render: (p) => (
            <>
              <Button variant="ghost" iconOnly icon="eye" title="Xem tổng hợp" onClick={() => view(p.id)} />
              {canEdit && <Button variant="ghost" disabled={busy} onClick={() => act(() => api('/api/ph/partners/' + p.id, 'PUT', { active: p.active ? 0 : 1 }))}>{p.active ? 'Ngừng hợp tác' : 'Hợp tác lại'}</Button>}
            </>
          ) },
        ]} />
      </Card>

      {detail && (
        <Card title={detail.name} actions={<Button variant="ghost" iconOnly icon="x" title="Đóng" onClick={() => setDetail(null)} />}>
          <p className="muted">MST {detail.tax_code || '—'} · TK {detail.bank_account || '—'} · {detail.contracts.length} hợp đồng</p>
          <Table rows={detail.contracts} empty={<Empty text="Đối tác chưa có hợp đồng" icon="file-medical" />} columns={[
            { key: 'contract_no', label: 'Số HĐ' },
            { key: 'range', label: 'Hiệu lực', render: (c) => `${c.start_date} → ${c.end_date}` },
            { key: 'scope', label: 'Phạm vi' },
            { key: 'commission_pct', label: 'HH %', num: true },
            { key: 'status', label: 'Trạng thái', render: (c) => <Tag tone={CONTRACT_ST[c.status]?.[0]}>{CONTRACT_ST[c.status]?.[1] || c.status}</Tag> },
          ]} />
        </Card>
      )}

      <Card title="Hợp đồng">
        <Table rows={contracts} empty={<Empty text="Chưa có hợp đồng" icon="file-medical" />} columns={[
          { key: 'contract_no', label: 'Số HĐ' },
          { key: 'partner_name', label: 'Đối tác' },
          { key: 'range', label: 'Hiệu lực', render: (c) => `${c.start_date} → ${c.end_date}` },
          { key: 'scope', label: 'Phạm vi' },
          { key: 'commission_pct', label: 'Hoa hồng %', num: true },
          { key: 'version', label: 'Phiên bản', num: true },
          { key: 'status', label: 'Trạng thái', render: (c) => <Tag tone={CONTRACT_ST[c.status]?.[0]}>{CONTRACT_ST[c.status]?.[1] || c.status}</Tag> },
          { key: 'act', label: '', render: (c) => (
            <>
              {canEdit && c.status !== 'terminated' && <Button variant="ghost" disabled={busy} onClick={() => terminate(c)}>Chấm dứt</Button>}
              <Button variant="ghost" iconOnly icon="list-ordered" title="Lịch sử phiên bản" onClick={() => ver(c.id)} />
            </>
          ) },
        ]} />
      </Card>

      {versions && (
        <Card title="Lịch sử phiên bản hợp đồng" actions={<Button variant="ghost" iconOnly icon="x" title="Đóng" onClick={() => setVersions(null)} />}>
          <Table rows={versions} empty={<Empty text="Hợp đồng chưa có thay đổi" icon="info" />} columns={[
            { key: 'version', label: 'Phiên bản', num: true },
            { key: 'changed_at', label: 'Thời điểm', render: (r) => date(r.changed_at) },
            { key: 'range', label: 'Hiệu lực cũ', render: (r) => `${r.snapshot.start_date} → ${r.snapshot.end_date}` },
            { key: 'pct', label: 'HH % cũ', num: true, render: (r) => r.snapshot.commission_pct },
          ]} />
        </Card>
      )}
    </>
  );
}
