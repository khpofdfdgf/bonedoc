// Hai thẻ của trang Cấu hình: cấu hình chung và giá trị theo chi nhánh (ghi đè + xem trước mẫu in).
import { useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { formData } from '../../lib/form.js';
import { Async, Button, Card, Empty, Field, FormGrid, Muted, Select, Tag, Toolbar, toast } from '../../ui/index.js';
import { joinStates } from './common.jsx';
import { SettingField, groupFields } from './SettingsFields.jsx';

export function GeneralTab({ isAdmin }) {
  const st = useApi('/api/adm/config');
  const [errors, setErrors] = useState({});
  const [save, saving] = useAction(async (e) => {
    e.preventDefault();
    setErrors({});
    try { await api('/api/adm/config', 'PUT', formData(e.currentTarget)); } catch (err) {
      if (err.data?.field) { setErrors({ [err.data.field]: err.message }); document.querySelector(`[data-setting="${err.data.field}"]`)?.focus(); }
      throw err;
    }
    toast('Đã lưu cấu hình');
    st.reload();
  });
  return (
    <Async state={st}>
      {(c) => (
        <>
          <Card>
            <form onSubmit={save} noValidate data-form="config">
              {groupFields(c.keys, c.fields).map((g) => (
                <fieldset key={g.name} style={{ border: 0, padding: 0, margin: '0 0 14px' }}>
                  <legend style={{ fontWeight: 600, marginBottom: 6 }}>{g.name}</legend>
                  <FormGrid>
                    {g.keys.map((k) => <SettingField key={k} name={k} meta={c.fields?.[k] && { ...c.fields[k], label: c.keys[k] }} value={c.values[k]} disabled={!isAdmin} error={errors[k]} />)}
                  </FormGrid>
                </fieldset>
              ))}
              {isAdmin && <Button variant="pri" type="submit" icon="save" busy={saving}>Lưu cấu hình</Button>}
            </form>
            <p className="muted">Mọi thay đổi được ghi nhật ký (giá trị trước/sau). Mẫu in dùng được các thẻ {'{clinic_name} {clinic_address} {clinic_phone} {clinic_email} {kcb_code} {branch_name} {date}'}.</p>
          </Card>
          <EmailSenderCard isAdmin={isAdmin} />
        </>
      )}
    </Async>
  );
}

// Thư của phòng khám gửi từ địa chỉ chung của hệ thống, nhưng tên người gửi là tên phòng khám.
// Tên và email trả lời lưu ở nền tảng (bảng tenants); không sửa được địa chỉ gửi ở đây.
export function EmailSenderCard({ isAdmin }) {
  const st = useApi('/api/adm/email-sender');
  const [errors, setErrors] = useState({});
  const [save, saving] = useAction(async (e) => {
    e.preventDefault();
    setErrors({});
    try { await api('/api/adm/email-sender', 'PUT', formData(e.currentTarget)); } catch (err) {
      if (err.data?.field) { setErrors({ [err.data.field]: err.message }); document.querySelector(`[data-f="${err.data.field}"]`)?.focus(); }
      throw err;
    }
    toast('Đã lưu tên email gửi khách');
    st.reload();
  });
  return (
    <Card title="Tên email gửi khách" icon="message">
      <div data-card="email-sender">
        <Async state={st}>{(d) => (
          <form onSubmit={save} noValidate data-form="clinic-email-sender" key={`${d.custom_name || ''}|${d.reply_to || ''}`}>
            <p>Thư gửi từ địa chỉ chung: <b data-f="from">{d.from_address || 'chưa đặt'}</b></p>
            <p>Người nhận sẽ thấy: <b data-f="preview">{d.preview}</b></p>
            <FormGrid>
              <Field label="Tên người gửi" hint="Để trống = tên phòng khám" error={errors.from_name}>
                <input name="from_name" data-f="from_name" defaultValue={d.custom_name || ''} maxLength={60} disabled={!isAdmin} />
              </Field>
              <Field label="Email nhận thư trả lời" hint="Không bắt buộc" error={errors.reply_to}>
                <input name="reply_to" data-f="reply_to" type="email" inputMode="email" defaultValue={d.reply_to || ''} maxLength={120} disabled={!isAdmin} />
              </Field>
            </FormGrid>
            {isAdmin && <Button variant="pri" type="submit" icon="save" busy={saving}>Lưu tên email</Button>}
            <Muted>Mọi phòng khám dùng chung một địa chỉ gửi. Ô này chỉ đổi phần tên hiện trước địa chỉ.</Muted>
          </form>
        )}</Async>
      </div>
    </Card>
  );
}

export function BranchTab({ isAdmin }) {
  const branches = useApi('/api/adm/branches');
  const [id, setId] = useState('');
  return (
    <Async state={branches}>
      {(brs) => {
        if (!brs.length) return <Empty text="Chưa có chi nhánh" icon="building" />;
        const cur = id || String(brs[0].id);
        return (
          <>
            <Toolbar>
              <Field label="Chi nhánh"><Select value={cur} onChange={(e) => setId(e.target.value)} options={brs.map((b) => [b.id, b.name])} /></Field>
            </Toolbar>
            <BranchConfig key={cur} id={cur} isAdmin={isAdmin} />
          </>
        );
      }}
    </Async>
  );
}

function BranchConfig({ id, isAdmin }) {
  const st = joinStates(useApi('/api/adm/config/effective?branch_id=' + id), useApi('/api/adm/config'));
  return <Async state={st}>{([ef, keys]) => <BranchForm id={id} ef={ef} keys={keys.keys} fields={keys.fields} isAdmin={isAdmin} reload={st.reload} />}</Async>;
}

function BranchForm({ id, ef, keys, fields, isAdmin, reload }) {
  const formRef = useRef(null);
  const [errors, setErrors] = useState({});
  const [preview, setPreview] = useState(null);
  const orig = Object.fromEntries(Object.entries(ef.values).map(([k, v]) => [k, v.value]));
  const [save, saving] = useAction(async (e) => {
    e.preventDefault();
    const diff = {};
    for (const [k, v] of Object.entries(formData(e.currentTarget))) if ((v ?? '') !== (orig[k] ?? '')) diff[k] = v;
    if (!Object.keys(diff).length) { toast('Không có thay đổi'); return; }
    setErrors({});
    try { await api('/api/adm/config/branch/' + id, 'PUT', diff); } catch (err) { if (err.data?.field) setErrors({ [err.data.field]: err.message }); throw err; }
    toast('Đã lưu ghi đè');
    reload();
  });
  const [show, previewing] = useAction(async () => {
    const o = formData(formRef.current);
    const r = await api('/api/adm/config/preview?branch_id=' + id, 'POST', { print_header: o.print_header, print_footer: o.print_footer });
    setPreview(`${r.header}\n\n[ nội dung phiếu ]\n\n${r.footer}`);
  });
  return (
    <>
      <Card title="Giá trị áp dụng cho chi nhánh">
        <form ref={formRef} onSubmit={save}>
          <FormGrid>
            {Object.entries(keys).map(([k, label]) => (
              <SettingField key={k} name={k} meta={fields?.[k] && { ...fields[k], label }} value={ef.values[k].value} disabled={!isAdmin} error={errors[k]}
                extra={ef.values[k].source === 'branch' ? <Tag tone="ok">Ghi đè</Tag> : <Tag>Chung</Tag>} />
            ))}
            {isAdmin && <div style={{ alignSelf: 'end' }}><Button variant="pri" type="submit" icon="save" busy={saving}>Lưu ghi đè</Button></div>}
          </FormGrid>
        </form>
        <p className="muted">Chỉ các ô khác với cấu hình chung mới được lưu thành ghi đè; xóa trắng một ô để quay về cấu hình chung.</p>
      </Card>
      <Card title="Xem trước mẫu in">
        <Toolbar><Button variant="ghost" icon="eye" onClick={() => show()} busy={previewing}>Xem trước</Button></Toolbar>
        <pre data-preview style={{ whiteSpace: 'pre-wrap', border: '1px dashed var(--border)', padding: 10, minHeight: 60 }}>{preview}</pre>
      </Card>
    </>
  );
}
