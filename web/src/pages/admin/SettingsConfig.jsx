// Hai thẻ của trang Cấu hình: cấu hình chung và giá trị theo chi nhánh (ghi đè + xem trước mẫu in).
import { useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { formData } from '../../lib/form.js';
import { Async, Button, Card, Empty, Field, FormGrid, Select, Tag, Toolbar, toast } from '../../ui/index.js';
import { joinStates } from './common.jsx';

export function GeneralTab({ isAdmin }) {
  const st = useApi('/api/adm/config');
  const [save, saving] = useAction(async (e) => {
    e.preventDefault();
    await api('/api/adm/config', 'PUT', formData(e.currentTarget));
    toast('Đã lưu cấu hình');
  });
  return (
    <Async state={st}>
      {(c) => (
        <Card>
          <form onSubmit={save}>
            <FormGrid>
              {Object.entries(c.keys).map(([k, label]) => (
                <Field key={k} label={label}><input name={k} defaultValue={c.values[k] ?? ''} disabled={!isAdmin} /></Field>
              ))}
              {isAdmin && <div style={{ alignSelf: 'end' }}><Button variant="pri" type="submit" icon="save" busy={saving}>Lưu cấu hình</Button></div>}
            </FormGrid>
          </form>
          <p className="muted">Mọi thay đổi được ghi nhật ký (giá trị trước/sau). Mẫu in dùng được các thẻ {'{clinic_name} {clinic_address} {clinic_phone} {clinic_email} {kcb_code} {branch_name} {date}'}.</p>
        </Card>
      )}
    </Async>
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
  return <Async state={st}>{([ef, keys]) => <BranchForm id={id} ef={ef} keys={keys.keys} isAdmin={isAdmin} reload={st.reload} />}</Async>;
}

function BranchForm({ id, ef, keys, isAdmin, reload }) {
  const formRef = useRef(null);
  const [preview, setPreview] = useState(null);
  const orig = Object.fromEntries(Object.entries(ef.values).map(([k, v]) => [k, v.value]));
  const [save, saving] = useAction(async (e) => {
    e.preventDefault();
    const diff = {};
    for (const [k, v] of Object.entries(formData(e.currentTarget))) if ((v ?? '') !== (orig[k] ?? '')) diff[k] = v;
    if (!Object.keys(diff).length) { toast('Không có thay đổi'); return; }
    await api('/api/adm/config/branch/' + id, 'PUT', diff);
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
              <Field key={k} label={<>{label} {ef.values[k].source === 'branch' ? <Tag tone="ok">Ghi đè</Tag> : <Tag>Chung</Tag>}</>}>
                <input name={k} defaultValue={ef.values[k].value ?? ''} disabled={!isAdmin} />
              </Field>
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
