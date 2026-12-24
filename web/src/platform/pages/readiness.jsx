// Cấu hình hệ thống: máy chủ đã sẵn sàng chạy thật chưa. Mỗi dòng Đạt / Thiếu / Cảnh báo + cách sửa + tên biến môi trường, và khung sửa thông tin công ty.
// API: GET /api/platform/readiness (chỉ trả có / không, không trả giá trị bí mật), GET|PUT /api/platform/company. Xem platform/modules/readiness.js.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { formData } from '../../lib/form.js';
import { date } from '../../lib/format.js';
import { Async, Button, Card, Field, FormGrid, Stat, Stats, Table, Tag, confirmBox, toast } from '../../ui/index.js';
import ScaleCard from './scale-card.jsx';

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

// Mã khôi phục khóa chủ (Đợt 10, POST /api/platform/key-recovery): cần mật khẩu, mã hiện MỘT lần để chép / in ra giấy.
// Máy chủ chỉ giữ bản khóa đã mã hóa bằng mã này. Mất tệp khóa chủ: dừng máy chủ, chạy node scripts/recover-key.js, nhập mã.
function printCode(code) {
  const w = window.open('', '_blank', 'width=640,height=420');
  if (!w) { toast('Trình duyệt chặn cửa sổ in. Hãy chép mã bằng tay.', true); return; }
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  w.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Mã khôi phục khóa chủ Bonedoc</title></head><body>`
    + `<h2>Mã khôi phục khóa chủ Bonedoc</h2><h1><code>${esc(code)}</code></h1>`
    + `<p>Tạo lúc: ${esc(new Date().toLocaleString('vi-VN'))}</p>`
    + '<p>Cất giấy này ở nơi riêng (két, tủ khóa), không để cạnh máy chủ. Ai có mã này và thư mục dữ liệu thì mở được dữ liệu.</p>'
    + '<p>Mất tệp khóa chủ: dừng máy chủ, chạy <code>node scripts/recover-key.js</code> trên máy chủ rồi nhập mã.</p></body></html>');
  w.document.close();
  w.focus();
  w.print();
}

// onCreated: tải lại bảng trạng thái; onDone: tải lại trạng thái mã SAU khi người dùng đã cất mã (tải sớm thì khung vẽ lại, mất mã đang hiện).
function RecoveryCard({ s, onCreated, onDone }) {
  const [code, setCode] = useState(null);
  const [error, setError] = useState('');
  const [make, busy] = useAction(async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    setError('');
    if (s.has && !(await confirmBox('Tạo mã mới thì mã cũ hết dùng. Tiếp tục?', { okText: 'Tạo mã mới' }))) return;
    let r;
    try { r = await api('/api/platform/key-recovery', 'POST', { password: form.elements.password.value }); } catch (err) { setError(err.message); throw err; }
    form.reset();
    setCode(r.code);
    onCreated();
  });
  return (
    <Card title="Mã khôi phục khóa chủ" icon="key" id="key-recovery-card">
      <div data-card="key-recovery">
        <p className="muted">Mất tệp khóa chủ thì dùng mã này cấp lại đúng khóa cũ, dữ liệu cũ vẫn mở được. Máy chủ không giữ mã: hãy chép hoặc in ra giấy, cất ở nơi riêng.</p>
        {code ? null : s.has
          ? <p data-f="status">{s.matches ? <Tag tone="ok">Đã có mã</Tag> : <Tag tone="warn">Mã cũ không khớp khóa đang dùng</Tag>} Tạo lúc {date(s.created_at)} bởi {s.created_by || '-'}.</p>
          : <p data-f="status"><Tag tone="bad">Chưa có mã</Tag> Mất tệp khóa chủ lúc này là mất dữ liệu đã mã hóa.</p>}
        {code ? (
          <div data-f="new-code">
            <p><b>Mã khôi phục (chỉ hiện một lần):</b></p>
            <p><code data-code style={{ fontSize: '1.3em', letterSpacing: '1px', userSelect: 'all' }}>{code}</code></p>
            <div className="toolbar">
              <Button icon="save" onClick={() => (navigator.clipboard ? navigator.clipboard.writeText(code) : Promise.reject(new Error('x'))).then(() => toast('Đã chép mã'), () => toast('Không chép được, hãy chép bằng tay', true))}>Chép mã</Button>
              <Button icon="printer" onClick={() => printCode(code)}>In mã</Button>
              <Button variant="pri" icon="check" data-a="done" onClick={() => { setCode(null); onDone(); }}>Tôi đã cất mã</Button>
            </div>
          </div>
        ) : (
          <form onSubmit={make} noValidate data-form="key-recovery">
            <FormGrid>
              <Field label="Mật khẩu của bạn (để xác nhận)" error={error}>
                <input name="password" type="password" autoComplete="current-password" required maxLength={200} aria-invalid={error ? true : undefined} />
              </Field>
            </FormGrid>
            <div style={{ marginTop: 10 }}><Button variant={s.has ? 'ghost' : 'pri'} type="submit" icon="key" busy={busy}>{s.has ? 'Tạo mã mới (mã cũ hết dùng)' : 'Tạo mã khôi phục'}</Button></div>
          </form>
        )}
      </div>
    </Card>
  );
}

export default function Readiness() {
  const st = useApi('/api/platform/readiness');
  const co = useApi('/api/platform/company');
  const kr = useApi('/api/platform/key-recovery');
  const reloadAll = () => { st.reload(); co.reload(); kr.reload(); };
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
      <ScaleCard />
      <Async state={kr}>{(s) => <RecoveryCard s={s} onCreated={st.reload} onDone={kr.reload} />}</Async>
      <Async state={co}>{(c) => <CompanyForm c={c} onSaved={reloadAll} />}</Async>
    </div>
  );
}
