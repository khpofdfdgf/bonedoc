// Phân quyền AI theo từng phòng khám: vai trò được dùng công cụ, quyền ghi và yêu cầu xác nhận.
// Dữ liệu lấy từ /api/ai/permissions; chỉ chủ phòng khám và quản trị viên được thay đổi.
import { useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { useSession } from '../lib/session.js';
import {
  Async, Button, Card, Field, Modal, Muted, Select, Stat, Stats, Table, Tag, Toolbar, confirmBox,
} from '../ui/index.js';

const STAFF_ROLES = ['owner', 'admin', 'manager', 'doctor', 'nurse', 'pharmacist', 'accountant', 'hr', 'technician', 'receptionist'];
const ROLE_LABELS = {
  owner: 'Chủ phòng khám',
  admin: 'Quản trị viên',
  manager: 'Quản lý',
  doctor: 'Bác sĩ',
  nurse: 'Điều dưỡng',
  pharmacist: 'Dược sĩ',
  accountant: 'Kế toán',
  hr: 'Nhân sự',
  technician: 'Kỹ thuật viên',
  receptionist: 'Lễ tân',
};
const SOURCES = {
  clinic: ['ok', 'Tùy chỉnh phòng khám'],
  platform: [undefined, 'Mặc định nền tảng'],
  default: ['warn', 'Mặc định hệ thống'],
  none: ['warn', 'Chưa cấu hình'],
};

function roleLabel(roleNames, role) {
  return roleNames?.[role] || ROLE_LABELS[role] || role;
}

function SourceTag({ source }) {
  const [tone, label] = SOURCES[source] || [undefined, source || 'Không rõ'];
  return <Tag tone={tone}>{label}</Tag>;
}

function RoleTags({ roles, roleNames }) {
  if ((roles || []).includes('*')) return <Tag tone="ok">Tất cả vai trò</Tag>;
  if (!roles?.length) return <Tag tone="warn">Không vai trò nào</Tag>;
  return <>{roles.map((r) => <Tag key={r}>{roleLabel(roleNames, r)}</Tag>)}</>;
}

function PermissionActions({ permission, onDone }) {
  const [reset, resetting] = useAction(
    async () => api(`/api/ai/permissions/${encodeURIComponent(permission.tool)}`, 'DELETE'),
    { ok: 'Đã trở về quyền mặc định', after: onDone },
  );
  const restore = async () => {
    const ok = await confirmBox(
      `Bỏ tùy chỉnh của công cụ “${permission.tool}”? Công cụ sẽ dùng lại quyền mặc định của nền tảng hoặc hệ thống.`,
      { title: 'Trở về quyền mặc định', okText: 'Trở về mặc định' },
    );
    if (ok) reset();
  };
  return (
    <>
      <Button variant="ghost" icon="edit" data-a="edit-ai-permission" onClick={() => onDone('edit', permission)} disabled={resetting}>Sửa</Button>
      {permission.source === 'clinic' && (
        <Button variant="ghost" icon="refresh" data-a="reset-ai-permission" onClick={restore} busy={resetting}>Mặc định</Button>
      )}
    </>
  );
}

export default function AiPermissions() {
  const st = useApi('/api/ai/permissions');
  const { roles: roleNames, hasRole } = useSession();
  const canEdit = hasRole('owner') || hasRole('admin');
  return (
    <Async state={st}>
      {(data) => <PermissionList data={data} roleNames={roleNames} canEdit={canEdit} reload={st.reload} />}
    </Async>
  );
}

function PermissionList({ data, roleNames, canEdit, reload }) {
  const permissions = data.permissions || [];
  const [query, setQuery] = useState('');
  const [source, setSource] = useState('');
  const [editing, setEditing] = useState(null);

  const roleOptions = useMemo(() => {
    const roles = new Set(STAFF_ROLES);
    Object.keys(roleNames || {}).forEach((r) => {
      if (r !== 'patient' && r !== 'partner') roles.add(r);
    });
    permissions.forEach((p) => (p.allowed_roles || []).forEach((r) => { if (r !== '*') roles.add(r); }));
    return [...roles].map((r) => ({ value: r, label: roleLabel(roleNames, r) }));
  }, [permissions, roleNames]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return permissions.filter((p) => {
      if (source && p.source !== source) return false;
      return !q || `${p.tool} ${p.description || ''}`.toLowerCase().includes(q);
    });
  }, [permissions, query, source]);

  const action = (kind, permission) => {
    if (kind === 'edit') setEditing(permission);
    else reload();
  };

  const columns = [
    {
      key: 'tool', label: 'Công cụ AI', render: (p) => (
        <>
          <b>{p.tool}</b>
          <div className="muted">{p.description || 'Không có mô tả'}</div>
        </>
      ),
    },
    { key: 'roles', label: 'Vai trò được dùng', render: (p) => <RoleTags roles={p.allowed_roles} roleNames={roleNames} /> },
    {
      key: 'write', label: 'Thao tác', render: (p) => (
        <>
          <Tag tone={p.can_write ? 'warn' : undefined}>{p.can_write ? 'Đọc và ghi' : 'Chỉ đọc'}</Tag>
          <div style={{ marginTop: 4 }}>
            <Tag tone={p.requires_confirmation ? 'ok' : 'warn'}>
              {p.requires_confirmation ? 'Cần xác nhận' : 'Không cần xác nhận'}
            </Tag>
          </div>
        </>
      ),
    },
    { key: 'source', label: 'Nguồn quyền', render: (p) => <SourceTag source={p.source} /> },
    {
      key: 'access', label: 'Với bạn', render: (p) => (
        p.has_access ? <Tag tone="ok">Được dùng</Tag> : <Tag>Không thuộc vai trò</Tag>
      ),
    },
  ];
  if (canEdit) {
    columns.push({
      key: 'actions', label: '', render: (p) => <PermissionActions permission={p} onDone={action} />,
    });
  }

  return (
    <>
      <Card
        title="Phân quyền AI"
        icon="lock"
        actions={<Button variant="ghost" icon="refresh" onClick={reload}>Tải lại</Button>}
      >
        <Muted>
          {data.clinic_name || data.tenant_code || 'Phòng khám'}: mỗi công cụ AI chỉ hoạt động trong vai trò được chọn.
          {' '}Quyền ghi cho phép thay đổi dữ liệu; xác nhận yêu cầu người dùng duyệt trước khi AI thực hiện.
        </Muted>
        {!canEdit && (
          <p className="muted">Bạn đang xem ở chế độ chỉ đọc. Chỉ chủ phòng khám hoặc quản trị viên được thay đổi phân quyền AI.</p>
        )}
      </Card>

      <Stats>
        <Stat label="Công cụ AI" value={permissions.length} icon="settings" />
        <Stat label="Tùy chỉnh phòng khám" value={(data.clinic_overrides || []).length} icon="edit" />
        <Stat label="Được phép ghi" value={permissions.filter((p) => p.can_write).length} icon="save" />
        <Stat label="Bạn được dùng" value={permissions.filter((p) => p.has_access).length} icon="check" />
      </Stats>

      <Card title="Mặc định hệ thống" icon="shield">
        <Muted>
          Khi chưa có tùy chỉnh của phòng khám hoặc mặc định nền tảng, công cụ dùng quyền này.
        </Muted>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', margin: '10px 0' }}>
          <RoleTags roles={['owner', 'admin', 'manager', 'doctor']} roleNames={roleNames} />
          <Tag>Chỉ đọc</Tag>
          <Tag tone="ok">Cần xác nhận</Tag>
        </div>
        <Muted>
          {permissions.filter((p) => p.source === 'default').length}/{permissions.length} công cụ đang dùng mặc định hệ thống.
        </Muted>
        <Button variant="ghost" icon="filter" onClick={() => setSource('default')}>Xem các công cụ này</Button>
      </Card>
      <Card title="Danh sách công cụ" icon="shield">
        <Toolbar>
          <Field label="Tìm công cụ">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tên hoặc mô tả công cụ"
              aria-label="Tìm công cụ AI"
            />
          </Field>
          <Field label="Nguồn quyền">
            <Select
              value={source}
              onChange={(e) => setSource(e.target.value)}
              options={[
                ['', 'Tất cả'],
                ['clinic', 'Tùy chỉnh phòng khám'],
                ['platform', 'Mặc định nền tảng'],
                ['default', 'Mặc định hệ thống'],
              ]}
            />
          </Field>
        </Toolbar>
        <Table
          rows={rows}
          columns={columns}
          rowKey="tool"
          empty={query || source ? 'Không có công cụ khớp bộ lọc' : 'Chưa có công cụ AI'}
          emptyIcon="lock"
          caption="Phân quyền sử dụng các công cụ AI"
        />
        <Muted>
          Hiển thị {rows.length}/{permissions.length} công cụ. Bỏ chọn mọi vai trò nếu muốn không cho vai trò nào sử dụng một công cụ.
        </Muted>
      </Card>

      {editing && (
        <EditPermission
          key={editing.tool}
          permission={editing}
          roleOptions={roleOptions}
          roleNames={roleNames}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); reload(); }}
        />
      )}
    </>
  );
}

function EditPermission({ permission, roleOptions, roleNames, onClose, onSaved }) {
  const originalRoles = permission.allowed_roles || [];
  const [allRoles, setAllRoles] = useState(originalRoles.includes('*'));
  const [selected, setSelected] = useState(originalRoles.filter((r) => r !== '*'));
  const [requiresConfirmation, setRequiresConfirmation] = useState(permission.requires_confirmation !== false);
  const [canWrite, setCanWrite] = useState(permission.can_write === true);
  const [save, saving] = useAction(
    async () => api('/api/ai/permissions', 'POST', {
      tool: permission.tool,
      allowed_roles: allRoles ? ['*'] : selected,
      requires_confirmation: requiresConfirmation,
      can_write: canWrite,
    }),
    { ok: 'Đã lưu phân quyền AI', after: onSaved },
  );

  const toggleRole = (role) => {
    setSelected((old) => (old.includes(role) ? old.filter((r) => r !== role) : [...old, role]));
  };
  const submit = (e) => {
    e.preventDefault();
    save();
  };
  const close = () => { if (!saving) onClose(); };

  return (
    <Modal
      open
      size="wide"
      icon="lock"
      title={`Sửa quyền: ${permission.tool}`}
      onClose={close}
      footer={(
        <>
          <Button onClick={close} disabled={saving}>Hủy</Button>
          <Button variant="pri" icon="save" type="submit" form="ai-permission-form" busy={saving}>Lưu phân quyền</Button>
        </>
      )}
    >
      <form id="ai-permission-form" onSubmit={submit}>
        <p style={{ marginTop: 0 }}>{permission.description || 'Không có mô tả cho công cụ này.'}</p>
        <fieldset style={{ border: 0, padding: 0, margin: '0 0 16px' }}>
          <legend style={{ fontWeight: 600, marginBottom: 8 }}>Vai trò được sử dụng</legend>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10 }}>
            <input type="checkbox" checked={allRoles} onChange={(e) => setAllRoles(e.target.checked)} disabled={saving} />
            Tất cả vai trò hiện tại và sau này (*)
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 8 }}>
            {roleOptions.map((r) => (
              <label key={r.value} style={{ display: 'flex', gap: 8, alignItems: 'center', opacity: allRoles ? 0.6 : 1 }}>
                <input
                  type="checkbox"
                  checked={allRoles || selected.includes(r.value)}
                  onChange={() => toggleRole(r.value)}
                  disabled={allRoles || saving}
                />
                {r.label}
              </label>
            ))}
          </div>
          {!allRoles && !selected.length && (
            <p className="muted">Đang chọn không vai trò nào: không ai có thể dùng công cụ này.</p>
          )}
        </fieldset>
        <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 10 }}>
          <input
            type="checkbox"
            checked={canWrite}
            onChange={(e) => setCanWrite(e.target.checked)}
            disabled={saving}
          />
          <span><b>Cho phép ghi dữ liệu</b><br /><span className="muted">Tắt để công cụ chỉ đọc, không tạo hoặc sửa dữ liệu.</span></span>
        </label>
        <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
          <input
            type="checkbox"
            checked={requiresConfirmation}
            onChange={(e) => setRequiresConfirmation(e.target.checked)}
            disabled={saving}
          />
          <span><b>Yêu cầu xác nhận trước khi thực hiện</b><br /><span className="muted">Người dùng phải duyệt thao tác trước khi AI ghi dữ liệu.</span></span>
        </label>
        {permission.source === 'clinic' && (
          <p className="muted">Nguồn hiện tại: tùy chỉnh của phòng khám. Vai trò đã chọn: {originalRoles.includes('*') ? 'tất cả' : originalRoles.map((r) => roleLabel(roleNames, r)).join(', ') || 'không vai trò nào'}.</p>
        )}
      </form>
    </Modal>
  );
}