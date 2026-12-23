// Khung "Cấu hình" của trang Gửi SMS / Gửi email: điền nhà cung cấp, khóa, giới hạn ngay trên giao diện (không cần sửa biến môi trường).
// API: GET|PUT /api/platform/<channel>/config { password, values: { KHÓA: 'giá trị' | '' (bỏ, dùng biến môi trường) } }.
// Ô bí mật không bao giờ hiện giá trị: để trống = giữ nguyên; bấm "Xóa" = bỏ giá trị đã lưu.
import { useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { Async, Button, Card, Field, FormGrid, Muted, Tag, toast } from '../ui/index.js';

const SOURCE = { ui: 'Đã lưu ở đây', env: 'Từ biến môi trường' };

function Form({ channel, fields, onSaved }) {
  const providerKey = fields[0].key;
  const init = useMemo(() => Object.fromEntries(fields.map((f) => [f.key, f.secret ? '' : f.value])), [fields]);
  const [vals, setVals] = useState(init);
  const [clear, setClear] = useState({});
  const [err, setErr] = useState({});
  const [pw, setPw] = useState('');
  const provider = vals[providerKey] || 'mock';
  const set = (k, v) => { setVals((o) => ({ ...o, [k]: v })); setErr((o) => ({ ...o, [k]: '' })); };
  const [save, busy] = useAction(async (e) => {
    e.preventDefault();
    const values = {};
    for (const f of fields) {
      if (f.secret) { if (clear[f.key]) values[f.key] = ''; else if (vals[f.key]) values[f.key] = vals[f.key]; }
      else if (String(vals[f.key] ?? '') !== String(init[f.key] ?? '')) values[f.key] = vals[f.key];
    }
    setErr({});
    let r;
    try { r = await api(`/api/platform/${channel}/config`, 'PUT', { password: pw, values }); } catch (x) { setErr({ [x.field || 'password']: x.message }); throw x; }
    setPw('');
    toast(r.changed.length ? `Đã lưu ${r.changed.length} mục. Có hiệu lực ngay.` : 'Không có gì thay đổi');
    onSaved();
  });
  const shown = (f) => !f.show || (Array.isArray(f.show) ? f.show.includes(provider) : f.show === provider);
  const input = (f) => {
    if (f.kind === 'select') return (
      <select name={f.key} value={vals[f.key] || (f.key === providerKey ? 'mock' : '')} onChange={(e) => set(f.key, e.target.value)}>
        {f.key !== providerKey && <option value="">(mặc định)</option>}
        {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    );
    if (f.kind === 'bool') return (
      <select name={f.key} value={vals[f.key] || ''} onChange={(e) => set(f.key, e.target.value)}>
        <option value="">(mặc định: tắt)</option><option value="1">Bật</option><option value="0">Tắt</option>
      </select>
    );
    if (f.secret) return (
      <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <input name={f.key} type="password" autoComplete="new-password" maxLength={f.max || 200} disabled={!!clear[f.key]}
          placeholder={f.set ? '•••••• đã đặt, để trống = giữ nguyên' : 'Chưa đặt'} value={vals[f.key]} onChange={(e) => set(f.key, e.target.value)} />
        {f.source === 'ui' && <Button type="button" variant="ghost" data-a={`clear-${f.key}`} onClick={(e) => { e.preventDefault(); setClear((o) => ({ ...o, [f.key]: !o[f.key] })); }}>{clear[f.key] ? 'Giữ lại' : 'Xóa'}</Button>}
      </span>
    );
    return <input name={f.key} type={f.kind === 'number' ? 'number' : 'text'} maxLength={f.max || 200} value={vals[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} />;
  };
  const group = (g) => fields.filter((f) => f.group === g && shown(f)).map((f) => (
    <Field key={f.key} label={<>{f.label} {f.source && <Tag tone={f.source === 'ui' ? 'ok' : undefined}>{SOURCE[f.source]}</Tag>}</>} error={err[f.key]} hint={f.hint || undefined}>
      {input(f)}
    </Field>
  ));
  return (
    <form onSubmit={save} noValidate data-form={`${channel}-config`}>
      <FormGrid>{group('main')}</FormGrid>
      <details style={{ marginTop: 10 }}>
        <summary>Giới hạn gửi (để trống = mặc định)</summary>
        <FormGrid>{group('limits')}</FormGrid>
      </details>
      <FormGrid>
        <Field label="Mật khẩu của bạn (để xác nhận)" error={err.password}>
          <input name="password" type="password" autoComplete="current-password" required maxLength={200} value={pw} onChange={(e) => setPw(e.target.value)} />
        </Field>
      </FormGrid>
      <div style={{ marginTop: 10 }}><Button variant="pri" type="submit" icon="save" busy={busy}>Lưu cấu hình</Button></div>
    </form>
  );
}

export default function GatewayConfig({ channel, onSaved }) {
  const st = useApi(`/api/platform/${channel}/config`);
  return (
    <Card title="Cấu hình" icon="settings" id={`${channel}-config`}>
      <Muted>Điền ở đây là chạy ngay, không cần sửa tệp hay khởi động lại. Giá trị lưu mã hóa. Ô để trống thì dùng biến môi trường (nếu có) hoặc mặc định.</Muted>
      <Async state={st}>{(d) => <Form key={JSON.stringify(d.fields.map((f) => [f.value, f.source]))} channel={channel} fields={d.fields} onSaved={() => { st.reload(); onSaved?.(); }} />}</Async>
    </Card>
  );
}
