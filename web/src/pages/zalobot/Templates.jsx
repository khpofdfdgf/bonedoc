// Mẫu tin ZBS (trước là ZNS): tin chăm sóc tách khỏi tin quảng cáo. Gửi thử luôn là mô phỏng.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formData } from '../../lib/form.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useSession } from '../../lib/session.js';
import { Async, Button, Card, Field, FormGrid, Modal, Select, Table, Tag, toast } from '../../ui/index.js';
import s from './zalobot.module.css';

export default function Templates() {
  const { hasRole } = useSession();
  const canEdit = hasRole('manager');
  const list = useApi('/api/zalobot/templates');
  const [edit, setEdit] = useState(null);   // null | {} (mới) | mẫu
  const [preview, setPreview] = useState(null);
  const [test, testing] = useAction(async (key) => { const r = await api(`/api/zalobot/templates/${key}/test`, 'POST', {}); setPreview(r); toast('Đã gửi thử mô phỏng vào cuộc trò chuyện thử'); return r; });
  const [save, saving] = useAction((o) => api('/api/zalobot/templates', 'PUT', o), { ok: 'Đã lưu mẫu tin', after: () => { setEdit(null); list.reload(); } });
  const submit = (e) => { e.preventDefault(); const o = formData(e.currentTarget); save({ ...o, key: edit.key || o.key, approved: !!o.approved, enabled: !!o.enabled }); };

  return (
    <div data-testid="zb-templates">
      <Card title="Mẫu tin ZBS" icon="message" actions={canEdit && <Button icon="plus" onClick={() => setEdit({})}>Thêm mẫu</Button>}>
        <p className="muted" style={{ marginTop: 0 }}>Mỗi mẫu phải được Zalo duyệt trước khi gửi thật. Tin chăm sóc (lịch hẹn, có kết quả mới...) chỉ báo chung "mở app để xem", không ghi chẩn đoán, kết quả hay tên thuốc. Tin quảng cáo là mẫu riêng, có nhãn [QC], cần đồng ý riêng và cách từ chối nhận tin.</p>
        <Async state={list}>
          {(rows) => (
            <Table rowKey="key" rows={rows} columns={[
              { key: 'label', label: 'Mẫu', render: (t) => <><b>{t.label}</b><br /><code>{t.key}</code></> },
              { key: 'kind', label: 'Loại', render: (t) => <Tag tone={t.kind === 'marketing' ? 'warn' : 'ok'}>{t.kind === 'marketing' ? 'Quảng cáo' : 'Chăm sóc'}</Tag> },
              { key: 'body', label: 'Nội dung', render: (t) => <span style={{ whiteSpace: 'pre-wrap' }}>{t.body}</span> },
              { key: 'template_id', label: 'Mã mẫu Zalo', render: (t) => t.template_id || <span className="muted">chưa có</span> },
              { key: 'approved', label: 'Trạng thái', render: (t) => <>{t.approved ? <Tag tone="ok">Zalo đã duyệt</Tag> : <Tag tone="warn">Chưa duyệt</Tag>} {!t.enabled && <Tag>Tắt</Tag>}</> },
              { key: 'act', label: '', render: (t) => (
                <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                  <Button icon="message" disabled={testing} onClick={() => test(t.key)}>Gửi thử</Button>
                  {canEdit && <Button icon="edit" onClick={() => setEdit(t)}>Sửa</Button>}
                </span>) },
            ]} />
          )}
        </Async>
        {preview && <div className={s.preview} data-testid="zb-preview"><b>Bản gửi thử (mô phỏng):</b><br />{preview.text}</div>}
      </Card>
      <Modal open={!!edit} title={edit?.key ? `Sửa mẫu ${edit.key}` : 'Thêm mẫu tin'} onClose={() => setEdit(null)}
        footer={<><Button onClick={() => setEdit(null)}>Hủy</Button><Button variant="pri" type="submit" form="zb-tpl" busy={saving}>Lưu</Button></>}>
        {edit && (
          <form id="zb-tpl" onSubmit={submit}>
            <FormGrid>
              {!edit.key && <Field label="Khóa (chữ thường, gạch dưới)"><input name="key" required pattern="[a-z][a-z0-9_]{2,40}" /></Field>}
              <Field label="Tên mẫu"><input name="label" defaultValue={edit.label} required maxLength={80} /></Field>
              {!edit.key && <Field label="Loại"><Select name="kind" defaultValue="care" options={[['care', 'Chăm sóc'], ['marketing', 'Quảng cáo']]} /></Field>}
              <Field label="Mã mẫu Zalo (template_id)"><input name="template_id" defaultValue={edit.template_id} maxLength={40} /></Field>
              <Field label="Nội dung (dùng {{ten_tham_so}})"><textarea name="body" defaultValue={edit.body} rows={4} required maxLength={400} /></Field>
              <label className="check"><input type="checkbox" name="approved" defaultChecked={!!edit.approved} /> Zalo đã duyệt mẫu</label>
              <label className="check"><input type="checkbox" name="enabled" defaultChecked={edit.enabled !== false} /> Đang dùng</label>
            </FormGrid>
          </form>
        )}
      </Modal>
    </div>
  );
}
