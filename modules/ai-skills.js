'use strict';
// Skill AI = mẫu hướng dẫn/prompt có tên, mô tả, trigger, nội dung, phạm vi, bật/tắt, version.
// Chỉ nạp vào system prompt khi bật và trigger khớp. Không eval, không chạy mã, không gọi HTTP, không là tool.
const crypto = require('node:crypto');

const MANAGER_ROLES = ['owner', 'admin', 'manager'];

module.exports = {
  name: 'ai-skills',
  menu: [
    { key: 'ai_skills', label: 'Skill AI', roles: MANAGER_ROLES, icon: 'robot', group: 'ai', order: 5 },
  ],
  routes(r, ctx) {
    const { fail } = ctx;
    const svc = () => ctx.platform?.services?.ai || fail(503, 'Dịch vụ AI chưa sẵn sàng');
    const rolesOf = (q) => q.user.roles || [];
    const hasRole = (q, list) => list.some((x) => rolesOf(q).includes(x));
    const isManager = (q) => hasRole(q, MANAGER_ROLES);
    const isAdmin = (q) => hasRole(q, ['owner', 'admin']);
    const tenant = (q) => ctx.tenant?.code;
    const bodyMark = (body) => ({
      length: String(body || '').length,
      sha256: crypto.createHash('sha256').update(String(body || '')).digest('hex').slice(0, 16),
    });
    const visible = (q, skill) => {
      if (!skill) return false;
      if (skill.scope === 'global') return true;
      return skill.scope === 'clinic' && skill.tenant_code === tenant(q);
    };
    const canManage = (q, skill) => {
      if (!skill || !isManager(q)) return false;
      if (skill.scope === 'global') return isAdmin(q);
      return skill.tenant_code === tenant(q);
    };
    const pub = (q, s) => ({
      id: s.id, scope: s.scope, tenant_code: s.tenant_code, name: s.name, description: s.description,
      trigger: s.trigger, content: s.content, enabled: s.enabled ? 1 : 0, version: s.version || 1,
      created_by: s.created_by, created_at: s.created_at, updated_at: s.updated_at,
      can_manage: canManage(q, s),
    });

    r.get('/api/ai/skills', '*', (q) => ({
      items: svc().skills.list(tenant(q)).map((s) => pub(q, s)),
    }));
    r.get('/api/ai/skills/:id', '*', (q) => {
      const s = svc().skills.get(q.params.id);
      if (!visible(q, s)) fail(404, 'Không thấy skill');
      return pub(q, s);
    });
    r.post('/api/ai/skills', MANAGER_ROLES, (q) => {
      const b = q.body || {};
      const scope = b.scope === 'global' ? 'global' : 'clinic';
      if (scope === 'global' && !isAdmin(q)) fail(403, 'Chỉ chủ phòng khám hoặc quản trị được tạo skill toàn nền tảng');
      const doc = svc().skills.create({ ...b, scope, tenant_code: tenant(q) }, q.user.username);
      q.audit('create', 'ai_skill', doc.id, { name: doc.name, scope: doc.scope, version: doc.version, content: bodyMark(doc.content) });
      return pub(q, doc);
    });
    r.put('/api/ai/skills/:id', MANAGER_ROLES, (q) => {
      const old = svc().skills.get(q.params.id);
      if (!visible(q, old)) fail(404, 'Không thấy skill');
      if (!canManage(q, old)) fail(403, old.scope === 'global' ? 'Chỉ chủ phòng khám hoặc quản trị được sửa skill toàn nền tảng' : 'Không có quyền sửa skill này');
      if (q.body?.scope !== undefined && q.body.scope !== old.scope) fail(400, 'Không đổi phạm vi skill khi sửa');
      const doc = svc().skills.update(old.id, { ...q.body, scope: old.scope, tenant_code: old.tenant_code });
      if (!doc) fail(404, 'Không thấy skill');
      q.audit('update', 'ai_skill', doc.id, { name: doc.name, scope: doc.scope, version: doc.version, content: bodyMark(doc.content) });
      return pub(q, doc);
    });
    r.del('/api/ai/skills/:id', MANAGER_ROLES, (q) => {
      const old = svc().skills.get(q.params.id);
      if (!visible(q, old)) fail(404, 'Không thấy skill');
      if (!canManage(q, old)) fail(403, old.scope === 'global' ? 'Chỉ chủ phòng khám hoặc quản trị được xóa skill toàn nền tảng' : 'Không có quyền xóa skill này');
      svc().skills.remove(old.id);
      q.audit('delete', 'ai_skill', old.id, { name: old.name, scope: old.scope, version: old.version || 1 });
      return { ok: true };
    });
  },
};