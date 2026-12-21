// Danh mục thuốc: form thêm, nhập CSV, chi tiết (giá, đơn vị quy đổi, mức tồn).
import { useState } from 'react';
import { api, raw } from '../../lib/api.js';
import { useAction } from '../../lib/hooks.js';
import { formData, readAsText } from '../../lib/form.js';
import { date, money, today } from '../../lib/format.js';
import { useSession } from '../../lib/session.js';
import { Async, Button, Card, Field, FormGrid, Select, Table, Tag, Toolbar, confirmBox, toast } from '../../ui/index.js';
import { DownloadButton, TabNote, compact, useMulti } from './common.jsx';

export const CC = { normal: 'Thường', antibiotic: 'Kháng sinh', narcotic: 'Gây nghiện', psychotropic: 'Hướng thần', precursor: 'Tiền chất' };

export function NewDrugForm({ suppliers, onDone }) {
  const [kind, setKind] = useState('drug');
  const [create, saving] = useAction(async (body) => api('/api/ph/drugs', 'POST', body), { ok: 'Đã thêm', after: onDone });
  const submit = (e) => {
    e.preventDefault();
    const f = compact(formData(e.currentTarget));
    if (f.requires_expiry === false) f.requires_expiry = 0; else delete f.requires_expiry;
    create(f);
  };
  return (
    <form className="card" onSubmit={submit}>
      <h3>Thêm thuốc / vật tư</h3>
      <FormGrid>
        <Field label="Loại"><Select name="kind" value={kind} onChange={(e) => setKind(e.target.value)} options={{ drug: 'Thuốc', supply: 'Vật tư y tế' }} /></Field>
        {kind === 'supply' && (
          <Field label="Phạm vi vật tư"><Select name="supply_scope" options={{ sale: 'Bán cho bệnh nhân', internal: 'Dùng nội bộ (không hiện ở kê đơn/bán)' }} /></Field>
        )}
        <Field label="Tên thương mại"><input name="name" required /></Field>
        <Field label="Hoạt chất (thuốc bắt buộc)"><input name="active_ingredient" /></Field>
        <Field label="Hàm lượng"><input name="strength" /></Field>
        <Field label="Dạng bào chế"><input name="dosage_form" /></Field>
        <Field label="Đường dùng"><input name="route" /></Field>
        <Field label="Đơn vị cơ bản"><input name="unit" required placeholder="viên, ống, chai..." /></Field>
        <Field label="Nhà sản xuất"><input name="manufacturer" /></Field>
        <Field label="Nước sản xuất"><input name="country" /></Field>
        <Field label="Số đăng ký"><input name="registration_no" /></Field>
        <Field label="Mã vạch"><input name="barcode" /></Field>
        <Field label="Nhóm thuốc (ví dụ Kháng sinh)"><input name="group_name" /></Field>
        <Field label="Nhóm kiểm soát"><Select name="control_class" options={CC} /></Field>
        <Field label="Giá bán (₫)"><input name="sale_price" type="number" min="0" /></Field>
        <Field label="Điều kiện bảo quản"><input name="storage" /></Field>
        <Field label="NCC mặc định"><Select name="default_supplier_id" placeholder="Chưa chọn" options={suppliers.filter((s) => s.active).map((s) => [s.id, s.name])} /></Field>
        <label style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><input type="checkbox" name="requires_expiry" defaultChecked style={{ width: 'auto' }} /> Bắt buộc hạn dùng (vật tư)</label>
      </FormGrid>
      <Toolbar style={{ margin: '10px 0 0' }}><Button variant="pri" type="submit" icon="save" busy={saving}>Lưu</Button></Toolbar>
    </form>
  );
}

export function ImportCard({ onDone }) {
  const [csv, setCsv] = useState('');
  const [res, setRes] = useState(null);
  const [imp, busy] = useAction(async () => {
    if (!csv.trim()) { toast('Chưa có dữ liệu CSV', true); return undefined; }
    const r = await api('/api/ph/drugs/import', 'POST', { csv });
    setRes(r);
    return r;
  }, { after: (r) => { if (r) onDone(); } });
  const pickFile = async (e) => { const f = e.target.files[0]; if (f) setCsv(await readAsText(f)); };
  return (
    <Card title="Nhập hàng loạt từ CSV (Excel: Lưu thành CSV UTF-8)">
      <p className="muted">Cột bắt buộc: name, unit (thuốc cần thêm active_ingredient). Dòng hợp lệ vẫn được tạo; dòng lỗi được liệt kê bên dưới.</p>
      <Toolbar>
        <input type="file" accept=".csv,text/csv" aria-label="Tệp CSV" onChange={pickFile} />
        <DownloadButton url="/api/ph/drugs/import-template" name="mau-nhap-thuoc.csv">Tải tệp mẫu</DownloadButton>
      </Toolbar>
      <textarea rows={6} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={'name,active_ingredient,unit,sale_price\nParacetamol 500mg,paracetamol,viên,1000'} aria-label="Nội dung CSV" />
      <Toolbar style={{ marginTop: 8 }}><Button variant="pri" icon="upload" busy={busy} onClick={imp}>Nhập</Button></Toolbar>
      {res && (
        <>
          <p>
            <Tag tone="ok">Đã tạo {res.created}/{res.total}</Tag>{' '}
            {res.errors.length > 0 && <Tag tone="bad">{res.errors.length} dòng lỗi</Tag>}
          </p>
          {res.errors.length > 0 && (
            <Table rows={res.errors} rowKey="row" columns={[
              { key: 'row', label: 'Dòng', num: true },
              { key: 'name', label: 'Tên' },
              { key: 'error', label: 'Lỗi' },
            ]} />
          )}
        </>
      )}
    </Card>
  );
}

export function DrugDetail({ d, suppliers, level, onClose, onChanged }) {
  const { hasRole } = useSession();
  const isMgr = hasRole('manager');
  const st = useMulti([`/api/ph/drugs/${d.id}/price-history`, `/api/ph/drugs/${d.id}/units`]);
  const after = () => { st.reload(); onChanged(); };

  const [savePrice, pricing] = useAction(async (f) => {
    // Giữ mã lỗi 409 để xử lý riêng (giá thấp hơn giá vốn bình quân)
    const url = `/api/ph/drugs/${d.id}/price`;
    let r = await raw(url, 'POST', f);
    if (r.status === 409 && r.data.below_cost && isMgr && (await confirmBox(`${r.data.error}\nXác nhận đặt giá thấp hơn giá vốn?`, { danger: true }))) {
      r = await raw(url, 'POST', { ...f, confirm_below_cost: true });
    }
    if (!r.ok) { toast(r.data.error || 'Lỗi', true); return undefined; }
    toast(r.data.applied ? 'Đã đổi giá' : 'Đã lên lịch đổi giá ngày ' + r.data.effective_from);
    return r.data;
  }, { after: (r) => { if (r) after(); } });
  const [saveUnit, unitBusy] = useAction(async (f) => api(`/api/ph/drugs/${d.id}/units`, 'PUT', compact(f)), { ok: 'Đã lưu đơn vị', after });
  const [saveLevel, levelBusy] = useAction(async (f) => {
    await api('/api/ph/levels', 'PUT', { drug_id: d.id, min_qty: f.min_qty ?? 0, reorder_qty: f.reorder_qty ?? 0 });
    await api('/api/ph/drugs/' + d.id, 'PUT', { group_name: f.group_name || null, default_supplier_id: f.default_supplier_id || null });
  }, { ok: 'Đã lưu', after });

  return (
    <Card title={d.name} actions={<Button variant="ghost" icon="x" onClick={onClose}>Đóng</Button>}>
      <Async state={st}>
        {([hist, units]) => (
          <>
            <div className="grid">
              <form key={`p${d.sale_price}`} onSubmit={(e) => { e.preventDefault(); savePrice(formData(e.currentTarget)); }}>
                <h3>Đổi giá bán</h3>
                <FormGrid>
                  <Field label="Giá mới (₫)"><input name="price" type="number" min="0" required defaultValue={d.sale_price} /></Field>
                  <Field label="Hiệu lực từ"><input name="effective_from" type="date" min={today()} defaultValue={today()} /></Field>
                  <Field label="Lý do"><input name="reason" /></Field>
                </FormGrid>
                <TabNote>Giá có ngày hiệu lực tương lai không ảnh hưởng hóa đơn cũ. Giá thấp hơn giá vốn bình quân cần quản lý xác nhận.</TabNote>
                <Button variant="pri" type="submit" icon="save" busy={pricing}>Lưu giá</Button>
              </form>
              <form onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget; saveUnit(formData(f)).then((r) => { if (r) f.reset(); }); }}>
                <h3>Đơn vị quy đổi</h3>
                <Table rows={units} rowKey="unit" columns={[
                  { key: 'unit', label: 'Đơn vị', render: (u) => <>{u.unit}{u.base ? <> <Tag>cơ bản</Tag></> : null}</> },
                  { key: 'factor', label: `= số ${d.unit}`, num: true },
                  { key: 'barcode', label: 'Mã vạch' },
                ]} />
                <FormGrid style={{ marginTop: 8 }}>
                  <Field label="Đơn vị mới (hộp, vỉ...)"><input name="unit" required /></Field>
                  <Field label="Hệ số (số nguyên dương)"><input name="factor" type="number" min="1" step="1" required /></Field>
                  <Field label="Mã vạch"><input name="barcode" /></Field>
                </FormGrid>
                <TabNote>Tồn kho luôn lưu theo đơn vị cơ bản. Sửa hệ số khi đã có tồn cần quyền quản lý và được ghi nhật ký.</TabNote>
                <Button variant="pri" type="submit" icon="plus" busy={unitBusy}>Lưu đơn vị</Button>
              </form>
              <form onSubmit={(e) => { e.preventDefault(); saveLevel(formData(e.currentTarget)); }}>
                <h3>Mức tồn &amp; nhà cung cấp</h3>
                <FormGrid>
                  <Field label="Tồn tối thiểu"><input name="min_qty" type="number" min="0" step="any" defaultValue={level?.min_qty ?? 0} /></Field>
                  <Field label="Mức đặt lại"><input name="reorder_qty" type="number" min="0" step="any" defaultValue={level?.reorder_qty ?? 0} /></Field>
                  <Field label="Nhóm thuốc (mốc cận date)"><input name="group_name" defaultValue={d.group_name ?? ''} /></Field>
                  <Field label="NCC mặc định"><Select name="default_supplier_id" placeholder="Chưa chọn" defaultValue={d.default_supplier_id ?? ''} options={suppliers.filter((s) => s.active).map((s) => [s.id, s.name])} /></Field>
                </FormGrid>
                <Button variant="pri" type="submit" icon="save" busy={levelBusy}>Lưu</Button>
              </form>
            </div>
            <h3 style={{ marginTop: 14 }}>Lịch sử giá</h3>
            <Table rows={hist} rowKey={(h, i) => h.id ?? i} empty="Chưa có thay đổi giá" emptyIcon="banknote" columns={[
              { key: 'changed_at', label: 'Thời điểm sửa', render: (h) => date(h.changed_at) },
              { key: 'changed_by_name', label: 'Người sửa' },
              { key: 'effective_from', label: 'Hiệu lực từ', render: (h) => <>{h.effective_from} {h.applied ? null : <Tag tone="warn">Chưa đến ngày</Tag>}</> },
              { key: 'old_price', label: 'Giá cũ', num: true, render: (h) => money(h.old_price) },
              { key: 'new_price', label: 'Giá mới', num: true, render: (h) => money(h.new_price) },
              { key: 'reason', label: 'Ghi chú', render: (h) => <>{h.reason} {h.below_cost ? <Tag tone="bad">Dưới giá vốn</Tag> : null}</> },
            ]} />
          </>
        )}
      </Async>
    </Card>
  );
}
