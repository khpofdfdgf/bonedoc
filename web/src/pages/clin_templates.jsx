// Tab "Mẫu bệnh án": tạo/sửa mẫu bệnh án theo chuyên khoa không cần lập trình. Sửa mẫu không làm đổi bệnh án đã lưu.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { Async, Button, Card, Empty, Field, FormGrid, Icon, Select, Tag, Toolbar, confirmBox } from '../ui/index.js';

const A = '/api/clinical/enc-templates';
const TYPES = { text: 'Chữ ngắn', textarea: 'Chữ dài', number: 'Số', date: 'Ngày', select: 'Chọn một' };
const blank = () => ({ name: '', specialty: '', fields: [{ key: '', label: '', type: 'text', options: [] }] });

function TemplateForm({ init, onCancel, onSaved }) {
  const [t, setT] = useState(() => ({ ...init, fields: init.fields.map((f) => ({ ...f, options: f.options || [], optText: (f.options || []).join(', ') })) }));
  const [save, busy] = useAction(async () => {
    const fields = t.fields.map((x) => ({
      key: x.key, label: x.label, type: x.type,
      ...(x.type === 'select' ? { options: x.optText.split(',').map((s) => s.trim()).filter(Boolean) } : {}),
    }));
    const body = { name: t.name, specialty: t.specialty, fields };
    return t.id ? api(`${A}/${t.id}`, 'PUT', body) : api(A, 'POST', body);
  }, { ok: 'Đã lưu mẫu', after: onSaved });
  const setField = (i, p) => setT((x) => ({ ...x, fields: x.fields.map((f, j) => (j === i ? { ...f, ...p } : f)) }));

  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <h3 className="inline"><Icon name="clipboard-list" /> {t.id ? 'Sửa mẫu' : 'Mẫu mới'}</h3>
      <FormGrid>
        <Field label="Tên mẫu"><input name="name" value={t.name} required onChange={(e) => setT({ ...t, name: e.target.value })} /></Field>
        <Field label="Chuyên khoa (mã ngắn)"><input name="specialty" value={t.specialty || ''} onChange={(e) => setT({ ...t, specialty: e.target.value })} /></Field>
      </FormGrid>
      <h3 style={{ marginTop: 14 }}>Các trường</h3>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Mã trường (a-z, 0-9, _)</th><th>Nhãn hiển thị</th><th>Kiểu</th><th>Lựa chọn (cách nhau bằng dấu phẩy)</th><th /></tr></thead>
          <tbody>
            {t.fields.map((x, i) => (
              <tr key={i}>
                <td><input value={x.key} pattern="[a-z][a-z0-9_]{0,39}" required style={{ width: 150 }} aria-label="Mã trường" onChange={(e) => setField(i, { key: e.target.value })} /></td>
                <td><input value={x.label} required style={{ width: '100%' }} aria-label="Nhãn hiển thị" onChange={(e) => setField(i, { label: e.target.value })} /></td>
                <td><Select value={x.type} options={TYPES} aria-label="Kiểu" onChange={(e) => setField(i, { type: e.target.value })} /></td>
                <td><input value={x.optText} disabled={x.type !== 'select'} style={{ width: '100%' }} aria-label="Lựa chọn" onChange={(e) => setField(i, { optText: e.target.value })} /></td>
                <td><Button variant="ghost" iconOnly icon="trash" iconSize={14} title={`Bỏ trường ${x.label || x.key}`} onClick={() => setT((v) => ({ ...v, fields: v.fields.filter((_, j) => j !== i) }))} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Toolbar style={{ margin: '8px 0 0' }}>
        <Button icon="plus" iconSize={14} onClick={() => setT((v) => ({ ...v, fields: [...v.fields, { key: '', label: '', type: 'text', optText: '' }] }))}>Thêm trường</Button>
        <span className="muted">Trường trùng mã giữa các mẫu dùng chung dữ liệu khi bác sĩ đổi mẫu.</span>
      </Toolbar>
      <Toolbar style={{ margin: '12px 0 0' }}>
        <Button variant="pri" type="submit" icon="save" busy={busy}>Lưu mẫu</Button>
        <Button variant="ghost" onClick={onCancel}>Hủy</Button>
      </Toolbar>
    </form>
  );
}

export default function ClinTemplates() {
  const st = useApi(`${A}?all=1`);
  const [edit, setEdit] = useState(null);   // null = không mở form; { ...mẫu, _k } để dựng lại form khi đổi mẫu
  const open = (t) => setEdit({ ...t, _k: Math.random() });
  const hide = async (t) => {
    if (!(await confirmBox('Ẩn mẫu này? Bệnh án đã lưu không bị ảnh hưởng.'))) return;
    try { await api(`${A}/${t.id}`, 'DELETE'); st.reload(); } catch { /* api đã hiện toast */ }
  };
  return (
    <div data-page="clin_templates">
      <Async state={st}>
        {(list) => (
          <>
            <Toolbar>
              <Button variant="pri" icon="plus" onClick={() => open(blank())}>Tạo mẫu mới</Button>
              <span className="muted">{list.filter((t) => t.active).length} mẫu đang dùng</span>
            </Toolbar>
            {edit && <TemplateForm key={edit._k} init={edit} onCancel={() => setEdit(null)} onSaved={() => { setEdit(null); st.reload(); }} />}
            <Card>
              {list.length ? (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Tên mẫu</th><th>Chuyên khoa</th><th className="num">Số trường</th><th className="num">Phiên bản</th><th>Trạng thái</th><th /></tr></thead>
                    <tbody>
                      {list.map((t) => (
                        <tr key={t.id}>
                          <td><b>{t.name}</b>{t.builtin ? <> <Tag>dựng sẵn</Tag></> : null}</td>
                          <td>{t.specialty}</td>
                          <td className="num">{t.fields.length}</td>
                          <td className="num">{t.version}</td>
                          <td><Tag tone={t.active ? 'ok' : 'bad'}>{t.active ? 'Đang dùng' : 'Đã ẩn'}</Tag></td>
                          <td>
                            <Button icon="edit" iconSize={14} onClick={() => open(JSON.parse(JSON.stringify(t)))}>Sửa</Button>{' '}
                            {t.active && <Button variant="ghost" icon="eye-off" iconSize={14} onClick={() => hide(t)}>Ẩn</Button>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <Empty text="Chưa có mẫu" icon="clipboard-list" />}
            </Card>
          </>
        )}
      </Async>
    </div>
  );
}
