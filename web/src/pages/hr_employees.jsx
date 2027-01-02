// Hồ sơ nhân viên: danh sách, thêm, nhập CSV, chứng chỉ sắp hết hạn, CCCD mã hóa (xem đầy đủ phải ghi lý do), chi tiết hồ sơ.
// Dữ liệu cá nhân (CCCD, MST, tài khoản ngân hàng) được bảo vệ theo quy định về bảo vệ dữ liệu cá nhân: mọi lần xem CCCD đầy đủ đều ghi nhật ký.
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { useAction, useApi, useDebounced } from '../lib/hooks.js';
import { downloadUrl, saveFile } from '../lib/download.js';
import { formData, readAsDataUrl, readAsText } from '../lib/form.js';
import { qs } from '../lib/format.js';
import { Async, Button, Card, Empty, Field, FormGrid, Select, Stat, Stats, Table, Tag, Toolbar, promptBox, toast } from '../ui/index.js';
import { StatusTag, d10, dropEmpty, useHrRoles } from './hr-people/common.jsx';

const ATT_KIND = [['id_scan', 'Scan CCCD'], ['degree', 'Bằng cấp'], ['cv', 'Sơ yếu lý lịch'], ['health', 'Khám sức khỏe'], ['other', 'Khác']];
const licTag = (l) => (l.state === 'expired' ? <Tag tone="bad">Hết hạn</Tag> : <Tag tone={l.days_left <= 30 ? 'bad' : 'warn'}>Còn {l.days_left} ngày</Tag>);

export default function HrEmployees() {
  const { canEdit } = useHrRoles();
  const all = useApi('/api/hr/employees');
  const exp = useApi('/api/hr/licenses/expiring?days=90');
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim(), 300);
  const found = useApi(dq ? '/api/hr/employees' + qs({ q: dq }) : null);
  const [panel, setPanel] = useState(null);   // 'add' | 'import' | null
  const [openId, setOpenId] = useState(null);
  const [shown, setShown] = useState({});     // id -> CCCD đầy đủ đã xem
  const detailRef = useRef(null);
  useEffect(() => { if (openId) detailRef.current?.scrollIntoView?.({ behavior: 'smooth' }); }, [openId]);

  const reveal = async (e) => {
    const reason = await promptBox('Lý do xem CCCD đầy đủ (được ghi nhật ký):', { required: true, title: 'Xem CCCD đầy đủ', placeholder: 'Tối thiểu 5 ký tự' });
    if (!reason) return;
    try {
      const r = await api(`/api/hr/employees/${e.id}/reveal-national-id`, 'POST', { reason });
      setShown((s) => ({ ...s, [e.id]: r.national_id }));
    } catch { /* đã báo lỗi */ }
  };
  const afterSave = () => { setPanel(null); all.reload(); found.reload(); };

  const columns = [
    { key: 'code', label: 'Mã' },
    { key: 'full_name', label: 'Họ tên' },
    { key: 'position', label: 'Chức danh' },
    { key: 'department', label: 'Phòng ban' },
    { key: 'national_id', label: 'CCCD', render: (e) => (
      <span className="inline">{shown[e.id] || e.national_id}
        {canEdit && !shown[e.id] && <Button variant="ghost" iconOnly icon="eye" title="Xem CCCD đầy đủ" onClick={() => reveal(e)} />}
      </span>) },
    { key: 'phone', label: 'SĐT' },
    { key: 'status', label: 'Trạng thái', render: (e) => <StatusTag status={e.status} /> },
    { key: 'open', label: '', render: (e) => <Button variant="ghost" icon="id-card" onClick={() => setOpenId(e.id)}>Hồ sơ</Button> },
  ];
  const list = dq ? found : all;

  return (
    <>
      <Async state={all}>
        {(rows) => (
          <Stats>
            <Stat label="Nhân viên" value={rows.length} />
            <Stat label="Đang làm" value={rows.filter((e) => e.status === 'working').length} />
            <Stat label="Chứng chỉ sắp hết hạn (90 ngày)" value={exp.data ? exp.data.length : '…'} />
          </Stats>
        )}
      </Async>
      <Toolbar>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm theo tên, mã, SĐT, chức danh..." aria-label="Tìm nhân viên" />
        {canEdit && <Button variant="pri" icon="user-plus" onClick={() => setPanel(panel === 'add' ? null : 'add')}>Thêm nhân viên</Button>}
        {canEdit && <Button icon="upload" onClick={() => setPanel(panel === 'import' ? null : 'import')}>Nhập CSV</Button>}
        <Button variant="ghost" icon="download" onClick={() => downloadUrl('/api/hr/employees-export', 'nhan-vien.csv').catch(() => {})}>Xuất CSV</Button>
        <Button variant="ghost" icon="download" onClick={() => downloadUrl('/api/hr/licenses/expiring-export?days=90', 'chung-chi-sap-het-han.csv').catch(() => {})}>Chứng chỉ sắp hết hạn</Button>
      </Toolbar>
      {panel === 'add' && <AddEmployee onDone={afterSave} onCancel={() => setPanel(null)} />}
      {panel === 'import' && <ImportCsv onDone={() => { all.reload(); found.reload(); }} />}
      {exp.data?.length > 0 && (
        <Card className="warn" title="Chứng chỉ hành nghề sắp hết hạn" icon="alert-triangle">
          <Table rows={exp.data} rowKey={(l, i) => l.id ?? i} columns={[
            { key: 'full_name', label: 'Nhân viên' }, { key: 'type', label: 'Loại' }, { key: 'number', label: 'Số' },
            { key: 'expires_at', label: 'Hết hạn', render: (l) => d10(l.expires_at) }, { key: 'tag', label: 'Tình trạng', render: licTag },
          ]} />
        </Card>
      )}
      <Card>
        <Async state={list}>
          {(rows) => <Table rows={rows} columns={columns} empty={<Empty text="Chưa có nhân viên" icon="users" />} />}
        </Async>
      </Card>
      <div ref={detailRef}>{openId && <Detail key={openId} id={openId} canEdit={canEdit} />}</div>
    </>
  );
}

function AddEmployee({ onDone, onCancel }) {
  const [save, busy] = useAction((o) => api('/api/hr/employees', 'POST', o), { ok: 'Đã lưu', after: onDone });
  const submit = (e) => {
    e.preventDefault();
    save(dropEmpty(formData(e.currentTarget), ['user_id']));
  };
  return (
    <form className="card" onSubmit={submit}>
      <h3>Thêm nhân viên</h3>
      <FormGrid>
        <Field label="Họ tên"><input name="full_name" required /></Field>
        <Field label="Ngày sinh"><input name="dob" type="date" required /></Field>
        <Field label="CCCD (9-12 số)"><input name="national_id" required pattern="\d{9,12}" /></Field>
        <Field label="Ngày vào làm"><input name="join_date" type="date" required /></Field>
        <Field label="Chức danh"><input name="position" required /></Field>
        <Field label="Phòng ban"><input name="department" /></Field>
        <Field label="Mã số thuế"><input name="tax_code" /></Field>
        <Field label="SĐT"><input name="phone" /></Field>
        <Field label="Số tài khoản"><input name="bank_account" /></Field>
        <Field label="Ngân hàng"><input name="bank_name" /></Field>
        <Field label="ID tài khoản đăng nhập"><input name="user_id" type="number" /></Field>
        <Field label="Cư trú thuế"><Select name="resident" options={[['1', 'Cá nhân cư trú'], ['0', 'Không cư trú (thuế 20%)']]} /></Field>
      </FormGrid>
      <p className="muted">CCCD được mã hóa khi lưu; danh sách chỉ hiện số đã che. Xem đầy đủ phải ghi lý do và được lưu nhật ký.</p>
      <Toolbar>
        <Button variant="pri" type="submit" icon="save" busy={busy}>Lưu</Button>
        <Button variant="ghost" icon="x" onClick={onCancel}>Hủy</Button>
      </Toolbar>
    </form>
  );
}

function ImportCsv({ onDone }) {
  const [res, setRes] = useState(null);
  const [run, busy] = useAction(async (file) => api('/api/hr/employees/import', 'POST', { csv: await readAsText(file) }), { after: (r) => { setRes(r); onDone(); } });
  const go = (e) => {
    e.preventDefault();
    const f = e.currentTarget.elements.csv.files[0];
    if (!f) { toast('Chọn tệp CSV', true); return; }
    run(f);
  };
  return (
    <Card title="Nhập nhân viên từ CSV" icon="upload">
      <p className="muted">
        Dùng Excel: Lưu thành "CSV UTF-8". Cột: Họ tên, Ngày sinh (YYYY-MM-DD), CCCD, Ngày vào làm, Chức danh, Phòng ban, Mã số thuế, SĐT. Tối đa 2000 dòng.{' '}
        <a href="/api/hr/employees-import-template" download>Tải tệp mẫu</a>
      </p>
      <form className="toolbar" onSubmit={go}>
        <input type="file" name="csv" accept=".csv,text/csv" aria-label="Tệp CSV" />
        <Button variant="pri" type="submit" icon="upload" busy={busy}>Nhập</Button>
      </form>
      {res && (
        <>
          <p><Tag tone="ok">Thành công {res.created}</Tag> <Tag tone={res.failed ? 'bad' : 'ok'}>Lỗi {res.failed}</Tag></p>
          {res.failed > 0 && (
            <>
              <Table rows={res.errors} rowKey={(x, i) => i} columns={[{ key: 'row', label: 'Dòng', num: true }, { key: 'name', label: 'Họ tên' }, { key: 'error', label: 'Lỗi' }]} />
              <Button variant="ghost" icon="download" onClick={() => saveFile('loi-nhap-nhan-vien.csv', res.error_csv, 'text/csv;charset=utf-8')}>Tải tệp lỗi</Button>
            </>
          )}
        </>
      )}
    </Card>
  );
}

function Detail({ id, canEdit }) {
  const e = useApi(`/api/hr/employees/${id}`);
  const lic = useApi(`/api/hr/employees/${id}/licenses`);
  const deps = useApi(`/api/hr/employees/${id}/dependants`);
  const att = useApi(`/api/hr/employees/${id}/attachments`);
  const tr = useApi(`/api/hr/employees/${id}/transfers`);
  const [kind, setKind] = useState('id_scan');
  const [addLic, savingL] = useAction((o) => api(`/api/hr/employees/${id}/licenses`, 'POST', o), { ok: 'Đã thêm chứng chỉ', after: lic.reload });
  const [addDep, savingD] = useAction((o) => api(`/api/hr/employees/${id}/dependants`, 'POST', o), { ok: 'Đã thêm', after: deps.reload });
  const [upload] = useAction(async (f) => {
    const data = (await readAsDataUrl(f)).split(',')[1] || '';
    return api(`/api/hr/employees/${id}/attachments`, 'POST', { filename: f.name, mime: f.type, kind, data });
  }, { ok: 'Đã đính kèm', after: att.reload });
  const submit = (fn) => async (ev) => {
    ev.preventDefault();
    const f = ev.currentTarget;
    if (await fn(formData(f))) f.reset();
  };
  const licOf = (l) => (l.state === 'valid' ? <Tag tone="ok">Còn hiệu lực</Tag> : <Tag tone="bad">{l.state === 'expired' ? 'Hết hạn' : 'Thu hồi'}</Tag>);

  return (
    <Async state={e}>
      {(emp) => (
        <Card title={`${emp.full_name} (${emp.code})`} icon="id-card">
          <Stats>
            <Stat label="Chức danh" value={emp.position} />
            <Stat label="Vào làm" value={emp.join_date} />
            <Stat label="MST" value={emp.tax_code || '-'} />
          </Stats>

          <h3>Chứng chỉ hành nghề</h3>
          <Async state={lic}>
            {(rows) => <Table rows={rows} empty={<Empty text="Chưa có chứng chỉ" icon="file-medical" />} columns={[
              { key: 'type', label: 'Loại' }, { key: 'number', label: 'Số' }, { key: 'expires_at', label: 'Hết hạn', render: (l) => d10(l.expires_at) }, { key: 'state', label: 'Trạng thái', render: licOf }]} />}
          </Async>
          {canEdit && (
            <form className="form-grid" onSubmit={submit(addLic)}>
              <Field label="Loại"><input name="type" defaultValue="CCHN" required /></Field>
              <Field label="Số"><input name="number" required /></Field>
              <Field label="Ngày hết hạn"><input name="expires_at" type="date" /></Field>
              <div><Button variant="pri" type="submit" icon="plus" busy={savingL}>Thêm chứng chỉ</Button></div>
            </form>
          )}

          <h3>Người phụ thuộc (giảm trừ thuế)</h3>
          <Async state={deps}>
            {(rows) => <Table rows={rows} empty={<Empty text="Chưa có người phụ thuộc" icon="users" />} columns={[
              { key: 'name', label: 'Họ tên' }, { key: 'relation', label: 'Quan hệ' }, { key: 'tax_code', label: 'MST' }, { key: 'from_month', label: 'Từ tháng' },
              { key: 'to_month', label: 'Đến tháng', render: (x) => x.to_month || 'Đang giảm trừ' }]} />}
          </Async>
          {canEdit && (
            <form className="form-grid" onSubmit={submit(addDep)}>
              <Field label="Họ tên"><input name="name" required /></Field>
              <Field label="Quan hệ"><input name="relation" /></Field>
              <Field label="MST người phụ thuộc" hint="Cần MST hoặc CCCD để được giảm trừ"><input name="tax_code" /></Field>
              <Field label="CCCD người phụ thuộc"><input name="national_id" /></Field>
              <Field label="Từ tháng"><input name="from_month" placeholder="YYYY-MM" required pattern="\d{4}-\d{2}" /></Field>
              <div><Button variant="pri" type="submit" icon="plus" busy={savingD}>Thêm</Button></div>
            </form>
          )}

          <h3>Tệp đính kèm</h3>
          <Table rows={att.data || []} empty={<Empty text="Chưa có tệp" icon="file-medical" />} columns={[
            { key: 'kind', label: 'Loại' },
            { key: 'filename', label: 'Tên tệp', render: (a) => <a href={`/api/hr/attachments/${a.id}`} target="_blank" rel="noreferrer">{a.filename}</a> },
            { key: 'size', label: 'Dung lượng', num: true, render: (a) => `${Math.round((a.size || 0) / 1024)} KB` }]} />
          {canEdit && (
            <Toolbar>
              <Select value={kind} onChange={(ev) => setKind(ev.target.value)} options={ATT_KIND} aria-label="Loại tệp" />
              <input type="file" aria-label="Chọn tệp (tối đa 1,3 MB)" onChange={(ev) => { const f = ev.target.files[0]; ev.target.value = ''; if (!f) return; if (f.size > 1.3 * 1024 * 1024) toast('Tệp tối đa 1,3 MB', true); else upload(f); }} />
            </Toolbar>
          )}

          <h3>Điều chuyển</h3>
          <Table rows={tr.data || []} empty={<Empty text="Chưa có điều chuyển" icon="repeat" />} columns={[
            { key: 'effective_date', label: 'Hiệu lực' },
            { key: 'from', label: 'Từ', render: (x) => `${x.from_department || ''} / ${x.from_position || ''}` },
            { key: 'to', label: 'Đến', render: (x) => `${x.to_department || ''} / ${x.to_position || ''}` },
            { key: 'reason', label: 'Lý do' }]} />

          {emp.history && (
            <>
              <h3>Lịch sử chỉnh sửa hồ sơ</h3>
              <Table rows={emp.history} empty={<Empty text="Chưa có chỉnh sửa" icon="log" />} columns={[
                { key: 'at', label: 'Thời điểm' }, { key: 'field', label: 'Trường' }, { key: 'old_value', label: 'Cũ' }, { key: 'new_value', label: 'Mới' }]} />
            </>
          )}
        </Card>
      )}
    </Async>
  );
}
