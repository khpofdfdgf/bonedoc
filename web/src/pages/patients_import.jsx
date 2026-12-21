// Nhập/xuất hồ sơ (TD-28): nhập bệnh nhân từ Excel (.xlsx) hoặc CSV, kiểm tra từng dòng, tải báo cáo dòng lỗi; xuất danh sách có kiểm soát.
import { useState } from 'react';
import { api, clinic } from '../lib/api.js';
import { saveFile } from '../lib/download.js';
import { formData } from '../lib/form.js';
import { useAction } from '../lib/hooks.js';
import { useSession } from '../lib/session.js';
import { Button, Card, Field, FormGrid, Icon, Select, Stat, Stats, Table, Tag, Toolbar, toast } from '../ui/index.js';

const b64 = (buf) => {
  let s = '';
  const a = new Uint8Array(buf);
  for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000));
  return btoa(s);
};

export default function PatientsImport() {
  const { can } = useSession();
  const canImp = can('reception.import_patients');
  const canExp = can('reception.export_patients');
  return (
    <div data-page="patients_import">
      {canImp && <ImportCard />}
      {canExp && <ExportCard />}
    </div>
  );
}

function ImportCard() {
  const [payload, setPayload] = useState(null);
  const [info, setInfo] = useState('');
  const [dry, setDry] = useState(true);
  const [res, setRes] = useState(null);
  const cl = clinic() ? '&clinic=' + encodeURIComponent(clinic()) : '';

  const onFile = async (e) => {
    const f = e.target.files[0];
    setPayload(null); setRes(null); setInfo('');
    if (!f) return;
    if (f.size > 8e6) { setInfo('Tệp quá lớn (tối đa 8 MB)'); return; }
    setPayload(/\.xlsx$/i.test(f.name) ? { format: 'xlsx', data: b64(await f.arrayBuffer()) } : { format: 'csv', data: await f.text() });
    setInfo(`${f.name} (${Math.round(f.size / 1024)} KB)`);
  };
  const [run, busy] = useAction(async () => api('/api/reception/patient-import', 'POST', { ...payload, dry_run: dry }), { after: (r) => setRes(r) });

  return (
    <Card title="Nhập hồ sơ bệnh nhân" icon="upload">
      <p className="muted">
        Cột bắt buộc: Họ tên, Ngày sinh (dd/mm/yyyy, yyyy-mm-dd hoặc năm). Cột nên có: Giới tính, SĐT, Địa chỉ, Số giấy tờ.
        Dòng trùng hồ sơ hiện có được đánh dấu và <b>không ghi đè</b>. Hồ sơ nhập vào chưa có đồng ý xử lý dữ liệu: cần ghi nhận khi bệnh nhân đến.
      </p>
      <Toolbar>
        <a className="ghost" role="button" href={`/api/reception/patient-import/template?format=xlsx${cl}`} download><Icon name="download" size={16} /> Tải mẫu Excel</a>
        <Field label="Tệp .xlsx hoặc .csv"><input type="file" accept=".xlsx,.csv,.tsv,.txt" onChange={onFile} /></Field>
        <label><input type="checkbox" checked={dry} onChange={(e) => setDry(e.target.checked)} /> Chỉ kiểm tra, chưa ghi</label>
        <Button variant="pri" icon="check" disabled={!payload} busy={busy} onClick={() => run()}>Chạy</Button>
      </Toolbar>
      <p className="muted">{info}</p>
      <div role="status">
        {busy && <p className="muted">Đang xử lý…</p>}
        {res && !busy && <ImportResult r={res} />}
      </div>
    </Card>
  );
}

function ImportResult({ r }) {
  return (
    <>
      <Stats>
        <Stat label="Tổng dòng" value={r.total} />
        <Stat label={r.dry_run ? 'Hợp lệ' : 'Đã tạo'} value={r.dry_run ? r.ok : r.created} />
        <Stat label="Trùng" value={r.duplicates} />
        <Stat label="Lỗi" value={r.errors} />
      </Stats>
      <p className="muted">
        {r.dry_run ? 'Chưa ghi gì. Bỏ chọn "Chỉ kiểm tra" rồi chạy lại để nhập.' : 'Đã nhập xong.'} ({(r.elapsed_ms / 1000).toFixed(1)} giây)
      </p>
      {r.problems.length > 0 && (
        <>
          <Toolbar>
            <Button variant="ghost" icon="download" onClick={() => saveFile('dong-loi-nhap-benh-nhan.csv', r.error_csv, 'text/csv;charset=utf-8')}>
              Tải báo cáo dòng lỗi/trùng (CSV)
            </Button>
          </Toolbar>
          <Table rows={r.problems.slice(0, 50)} rowKey={(x, i) => i} columns={[
            { key: 'row', label: 'Dòng', num: true },
            { key: 'status', label: 'Loại', render: (x) => <Tag tone={x.status === 'error' ? 'bad' : 'warn'}>{x.status === 'error' ? 'Lỗi' : 'Trùng'}</Tag> },
            { key: 'message', label: 'Lý do' },
          ]} />
          {r.problems.length > 50 && <p className="muted">Hiện 50 dòng đầu, tải báo cáo để xem đủ.</p>}
        </>
      )}
    </>
  );
}

function ExportCard() {
  const [exportIt, busy] = useAction(async (o) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(o)) if (v) q.set(k, v);
    // Máy chủ trả tệp nhị phân (xlsx) hoặc CSV: lấy Blob rồi lưu, lỗi đọc từ JSON như trang cũ
    const r = await fetch('/api/reception/patient-export?' + q, {
      headers: { 'X-Requested-With': 'clinic', ...(clinic() ? { 'X-Clinic': clinic() } : {}) }, credentials: 'same-origin',
    });
    if (!r.ok) { const d = await r.json().catch(() => ({})); toast(d.error || 'Không xuất được', true); return null; }
    saveFile('danh-sach-benh-nhan.' + (o.format === 'csv' ? 'csv' : 'xlsx'), await r.blob());
    toast('Đã xuất danh sách (ghi nhật ký)');
    return true;
  });
  return (
    <Card title="Xuất danh sách bệnh nhân" icon="download">
      <p className="muted">
        Chỉ gồm mã, họ tên, ngày sinh, giới tính, SĐT, địa chỉ. Không gồm số giấy tờ và dữ liệu sức khỏe.
        Mỗi lần xuất được ghi nhật ký kèm mục đích.
      </p>
      <form onSubmit={(e) => { e.preventDefault(); exportIt(formData(e.currentTarget)); }}>
        <FormGrid>
          <Field label="Mục đích">
            <Select name="purpose" options={{ care: 'Chăm sóc khách hàng (chỉ người đã đồng ý nhận tin)', other: 'Khác (nội bộ)' }} />
          </Field>
          <Field label="Lý do / chương trình *"><input name="reason" required minLength={3} maxLength={200} /></Field>
          <Field label="Giới tính"><Select name="gender" options={{ female: 'Nữ', male: 'Nam' }} placeholder="Tất cả" /></Field>
          <Field label="Tạo từ ngày"><input type="date" name="from" /></Field>
          <Field label="đến ngày"><input type="date" name="to" /></Field>
          <Field label="Định dạng"><Select name="format" options={{ xlsx: 'Excel (.xlsx)', csv: 'CSV' }} /></Field>
          <div style={{ alignSelf: 'end' }}><Button variant="pri" type="submit" icon="download" busy={busy}>Xuất</Button></div>
        </FormGrid>
      </form>
    </Card>
  );
}
