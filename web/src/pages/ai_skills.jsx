// Skill AI: mẫu hướng dẫn/prompt có tên, mô tả, trigger, phạm vi, bật/tắt và version.
// Skill chỉ được chèn vào system prompt khi bật; không chạy mã, eval hay HTTP.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { formData } from '../lib/form.js';
import { useAction, useApi } from '../lib/hooks.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Field, FormGrid, Modal, Muted, Select, Table, Tag, confirmBox, toast } from '../ui/index.js';

const SCOPE = { clinic: 'Riêng phòng khám', global: 'Dùng chung toàn nền tảng' };
const ENABLED = { 1: 'Bật', 0: 'Tắt' };

function SkillForm({ id, initial, scopes, busy, onCancel, onSubmit }) {
  return (
    <form id={id} onSubmit={(e) => { e.preventDefault(); onSubmit(formData(e.currentTarget)); }}>
      <FormGrid>
        <Field label="Phạm vi"><Select name="scope" options={scopes} defaultValue={initial.scope || 'clinic'} /></Field>
        <Field label="Tên skill"><input name="name" required minLength={2} maxLength={120} defaultValue={initial.name || ''} /></Field>
        <Field label="Trạng thái"><Select name="enabled" options={ENABLED} defaultValue={String(initial.enabled ?? 1)} /></Field>
      </FormGrid>
      <Field label="Mô tả"><input name="description" maxLength={500} defaultValue={initial.description || ''} /></Field>
      <Field label="Trigger (từ khóa cách nhau bởi dấu phẩy; để trống = luôn áp dụng)">
        <input name="trigger" maxLength={300} defaultValue={initial.trigger || ''} placeholder="đau họng, sốt, ho" />
      </Field>
      <Field label="Nội dung hướng dẫn">
        <textarea name="content" required minLength={10} rows={10} maxLength={20000} defaultValue={initial.content || ''} />
      </Field>
      <Muted>Skill là prompt/hướng dẫn cho AI, không phải mã chạy, không gọi HTTP và không thêm công cụ.</Muted>
      <div className="modal-foot" style={{ padding: 0, marginTop: 12 }}>
        <Button variant="ghost" type="button" onClick={onCancel}>Hủy</Button>
        <Button variant="pri" type="submit" icon="save" busy={busy}>Lưu</Button>
      </div>
    </form>
  );
}

function EditSkill({ id, scopes, onClose, onDone }) {
  const st = useApi(`/api/ai/skills/${id}`);
  const [save, saving] = useAction(
    async (data) => api(`/api/ai/skills/${id}`, 'PUT', { ...data, enabled: Number(data.enabled) === 1 }),
    { ok: 'Đã lưu skill', after: onDone },
  );
  return (
    <Async state={st}>
      {(skill) => (
        <SkillForm id={`skill-edit-${id}`} initial={skill} scopes={scopes} busy={saving} onCancel={onClose}
          onSubmit={(data) => save(data)} />
      )}
    </Async>
  );
}

export default function AiSkillsPage() {
  const st = useApi('/api/ai/skills');
  const { hasRole } = useSession();
  const canWrite = hasRole('owner') || hasRole('admin') || hasRole('manager');
  const isAdmin = hasRole('owner') || hasRole('admin');
  const scopes = isAdmin ? SCOPE : { clinic: SCOPE.clinic };
  const [editing, setEditing] = useState(null);
  const [adding, setAdding] = useState(false);
  const [create, creating] = useAction(
    async (data) => api('/api/ai/skills', 'POST', { ...data, enabled: Number(data.enabled) === 1 }),
    { ok: 'Đã thêm skill', after: () => { setAdding(false); st.reload(); } },
  );
  const [toggle, toggling] = useAction(
    async (s) => api(`/api/ai/skills/${s.id}`, 'PUT', {
      scope: s.scope, name: s.name, description: s.description, trigger: s.trigger,
      content: s.content, enabled: !s.enabled,
    }),
    { ok: 'Đã đổi trạng thái', after: st.reload },
  );
  const [remove, removing] = useAction(
    async (id) => api(`/api/ai/skills/${id}`, 'DELETE'),
    { ok: 'Đã xóa skill', after: st.reload },
  );

  const columns = [
    { key: 'name', label: 'Tên skill', render: (s) => <><b>{s.name}</b><div className="muted">{s.description || 'Không có mô tả'}</div></> },
    { key: 'scope', label: 'Phạm vi', render: (s) => <Tag tone={s.scope === 'global' ? 'info' : undefined}>{s.scope === 'global' ? 'Toàn nền tảng' : 'Phòng khám'}</Tag> },
    { key: 'trigger', label: 'Trigger', render: (s) => s.trigger || <span className="muted">Luôn áp dụng</span> },
    { key: 'enabled', label: 'Trạng thái', render: (s) => <Tag tone={s.enabled ? 'ok' : 'warn'}>{s.enabled ? 'Bật' : 'Tắt'}</Tag> },
    { key: 'version', label: 'Version', render: (s) => `v${s.version || 1}` },
    { key: 'created_by', label: 'Người tạo' },
    {
      key: 'actions', label: '', render: (s) => (
        s.can_manage ? (
          <div className="btn-group">
            <Button variant="ghost" icon="edit" disabled={toggling || removing} onClick={() => setEditing(s.id)}>Sửa</Button>
            <Button variant="ghost" icon="refresh" disabled={toggling || removing} onClick={() => toggle(s)}>{s.enabled ? 'Tắt' : 'Bật'}</Button>
            <Button
              variant="ghost"
              icon="trash"
              disabled={toggling || removing}
              onClick={async () => {
                const ok = await confirmBox(`Xóa skill “${s.name}”?`, { title: 'Xóa skill', okText: 'Xóa' });
                if (ok) remove(s.id);
              }}
            >Xóa</Button>
          </div>
        ) : <span className="muted">Chỉ xem</span>
      ),
    },
  ];

  return (
    <>
      <Card
        title="Skill AI"
        icon="robot"
        actions={canWrite ? <Button variant="pri" icon="plus" onClick={() => setAdding(true)}>Thêm skill</Button> : null}
      >
        <Muted>
          Skill là mẫu hướng dẫn/prompt. AI dùng skill đã bật khi trigger khớp; trigger rỗng áp dụng cho mọi câu hỏi.
          {' '}Skill toàn nền tảng chỉ chủ phòng khám/quản trị được sửa; quản lý chỉ quản lý skill phòng khám.
        </Muted>
      </Card>
      <Async state={st}>
        {(data) => (
          <Card>
            <Table rows={data.items || []} rowKey="id" columns={columns} empty={<span className="muted">Chưa có skill</span>} />
          </Card>
        )}
      </Async>
      <Modal open={adding} title="Thêm skill" icon="plus" onClose={() => setAdding(false)}>
        <SkillForm id="skill-add" initial={{}} scopes={scopes} busy={creating} onCancel={() => setAdding(false)} onSubmit={(data) => create(data)} />
      </Modal>
      <Modal open={!!editing} title="Sửa skill" icon="edit" onClose={() => setEditing(null)}>
        {editing && (
          <EditSkill
            id={editing}
            scopes={scopes}
            onClose={() => setEditing(null)}
            onDone={() => { setEditing(null); st.reload(); }}
          />
        )}
      </Modal>
    </>
  );
}