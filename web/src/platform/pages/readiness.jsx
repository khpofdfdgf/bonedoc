// Cấu hình hệ thống: máy chủ đã sẵn sàng chạy thật chưa. Mỗi dòng Đạt / Thiếu / Cảnh báo + cách sửa + tên biến môi trường, và khung sửa thông tin công ty.
// API: GET /api/platform/readiness (chỉ trả có / không, không trả giá trị bí mật), GET|PUT /api/platform/company. Xem platform/modules/readiness.js.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { formData } from '../../lib/form.js';
import { Async, Button, Card, Field, FormGrid, Stat, Stats, Table, Tag, toast } from '../../ui/index.js';

const ST = { ok: ['ok', 'Đạt'], missing: ['bad', 'Thiếu'], warn: ['warn', 'Cảnh báo'] };
const FIELD_ORDER = ['name', 'tax_code', 'address', 'phone', 'email', 'ecommerce_notice'];
const INPUT = { tax_code: { inputMode: 'numeric', placeholder: '10 hoặc 13 số' }, phone: { type: 'tel' }, email: { type: 'email' } };

function Rows({ rows }) {
  return (
    <Table rows={rows} rowKey="key" columns={[
      { key: 'status', label: 'Trạng thái', render: (r) => <Tag tone={ST[r.status][0]} data-status={r.status}>{ST[r.status][1]}</Tag> },
      { key: 'label', label: 'Mục', render: (r) => <b>{r.label}</b> },
      { key: 'detail', label: 'Hiện trạng' },
      { key: 'fix', label: 'Cách sửa', render: (r) => (r.fix ? <span>{r.fix}</span> : <span className="muted">-</span>) },
      { key: 'env', label: 'Biến môi trường', render: (r) => (r.env?.length ? r.env.map((e) => <code key={e} style={{ display: 'block' }}>{e}</code>) : <span className="muted">-</span>) },
    ]} />
  );
}

function CompanyForm({ c, onSaved }) {
  const [errors, setErrors] = useState({});
  const [save, saving] = useAction(async (e) => {
    e.preventDefault();
    setErrors({});
    try { await api('/api/platform/company', 'PUT', formData(e.currentTarget)); } catch (err) {
      if (err.data?.field) setErrors({ [err.data.field]: err.message });
      throw err;
    }
    toast('Đã lưu thông tin công ty');
    onSaved();
  });
  return (
    <Card title="Thông tin công ty" icon="briefcase" id="company-card">
      <p className="muted">Hiện ở chân trang web phần mềm. Để trống một ô là chưa có (trang ghi "Đang cập nhật"). Mỗi lần sửa được ghi vào nhật ký nền tảng.</p>
      <form onSubmit={save} noValidate data-form="company">
        <FormGrid>
          {FIELD_ORDER.map((k) => (
            <Field key={k} label={c.labels[k]} error={errors[k]} hint={c.from_legal[k] ? 'Đang lấy từ khóa pháp lý platform.company_*; nhập ở đây để thay.' : undefined}>
              <input name={k} defaultValue={c.values[k] ?? ''} maxLength={k === 'name' ? 200 : k === 'address' ? 300 : 200} aria-invalid={errors[k] ? true : undefined} {...(INPUT[k] || {})} />
            </Field>
          ))}
        </FormGrid>
        <div style={{ marginTop: 10 }}><Button variant="pri" type="submit" icon="save" busy={saving}>Lưu thông tin công ty</Button></div>
      </form>
    </Card>
  );
}

export default function Readiness() {
  const st = useApi('/api/platform/readiness');
  const co = useApi('/api/platform/company');
  const reloadAll = () => { st.reload(); co.reload(); };
  return (
    <div data-view="readiness">
      <Async state={st}>
        {(d) => (
          <>
            <Stats>
              <Stat label="Đạt" value={d.summary.ok} tone="ok" />
              <Stat label="Thiếu" value={d.summary.missing} tone={d.summary.missing ? 'bad' : undefined} />
              <Stat label="Cảnh báo" value={d.summary.warn} tone={d.summary.warn ? 'warn' : undefined} />
            </Stats>
            <Card title={d.ready ? 'Sẵn sàng chạy thật (còn xem các cảnh báo)' : 'Chưa sẵn sàng chạy thật'} icon="settings" actions={<Button variant="ghost" icon="refresh" onClick={reloadAll}>Kiểm lại</Button>}>
              <p className="muted">Trang chỉ cho biết có hay không, không hiện giá trị bí mật. Đổi biến môi trường xong cần khởi động lại máy chủ rồi bấm "Kiểm lại". Hướng dẫn: docs/VAN_HANH.md.</p>
              <Rows rows={d.rows} />
            </Card>
          </>
        )}
      </Async>
      <Async state={co}>{(c) => <CompanyForm c={c} onSaved={reloadAll} />}</Async>
    </div>
  );
}
