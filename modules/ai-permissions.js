'use strict';
// Hệ thống phân quyền AI: AI có quyền như con người, trừ mục tài khoản
// Quyền được quản lý qua phân quyền của từng phòng khám và phân quyền mặc định từ admin nền tảng

const L = require('../platform/modules/ai/lib');

const AI_TOOL_DEFS = require('./ai.js').toolDefs || {};
function aiTools(ctx) {
  const svc = ctx.platform?.services?.ai;
  if (typeof svc?.listTools === 'function') return svc.listTools();
  const defs = Object.keys(AI_TOOL_DEFS).length ? AI_TOOL_DEFS : (svc?.toolDefs || {});
  return Object.entries(defs).map(([name, d]) => ({ name, description: d.description || '' }));
}

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_permission_defaults (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tool_name TEXT NOT NULL,
      allowed_roles TEXT NOT NULL,
      requires_confirmation INTEGER DEFAULT 1,
      can_write INTEGER DEFAULT 0,
      priority INTEGER DEFAULT 100,
      tenant_code TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(tool_name, tenant_code)
    );
    CREATE TABLE IF NOT EXISTS ai_permission_overrides (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_code TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      allowed_roles TEXT NOT NULL,
      requires_confirmation INTEGER DEFAULT 1,
      can_write INTEGER DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      created_by TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_by TEXT NOT NULL,
      UNIQUE(tenant_code, tool_name)
    );
  `);
}
module.exports = {
  name: 'ai-permissions',
  migrate,
  menu: [
    { key: 'ai_permissions', label: 'Phân quyền AI', roles: ['owner', 'admin', 'manager'], icon: 'lock', group: 'ai', order: 3 },
  ],
  routes(r, ctx) {
    const { db, fail } = ctx;

    // Lấy danh sách quyền AI cho phòng khám hiện tại
    r.get('/api/ai/permissions', ['owner', 'admin', 'manager'], (q) => {
      const tenant = ctx.tenant?.code;

      // Lấy quyền mặc định từ admin nền tảng
      const platformDefaults = db.all(`
        SELECT tool_name, allowed_roles, requires_confirmation, can_write
        FROM ai_permission_defaults
        WHERE tenant_code IS NULL OR tenant_code = ?
        ORDER BY priority`, tenant);

      // Lấy quyền tùy chỉnh của phòng khám
      const clinicOverrides = db.all(`
        SELECT tool_name, allowed_roles, requires_confirmation, can_write
        FROM ai_permission_overrides
        WHERE tenant_code = ?`, tenant);

      // Lấy danh sách tools AI
      const allTools = aiTools(ctx);

      // Kết hợp quyền
      const permissions = allTools.map(tool => {
        // Tìm override của phòng khám
        const override = clinicOverrides.find(o => o.tool_name === tool.name);
        // Tìm default từ nền tảng
        const platformDefault = platformDefaults.find(d => d.tool_name === tool.name);

        let allowedRoles = [];
        let requiresConfirm = true;
        let canWrite = false;
        let source = 'none';

        if (override) {
          allowedRoles = JSON.parse(override.allowed_roles || '[]');
          requiresConfirm = override.requires_confirmation === 1;
          canWrite = override.can_write === 1;
          source = 'clinic';
        } else if (platformDefault) {
          allowedRoles = JSON.parse(platformDefault.allowed_roles || '[]');
          requiresConfirm = platformDefault.requires_confirmation === 1;
          canWrite = platformDefault.can_write === 1;
          source = 'platform';
        } else {
          // Default mặc định: chỉ đọc, cần xác nhận
          allowedRoles = ['owner', 'admin', 'manager', 'doctor'];
          requiresConfirm = true;
          canWrite = false;
          source = 'default';
        }

        return {
          tool: tool.name,
          description: tool.description,
          allowed_roles: allowedRoles,
          requires_confirmation: requiresConfirm,
          can_write: canWrite,
          source,
          has_access: allowedRoles.includes('*') || allowedRoles.some(role => (q.user.roles || []).includes(role))
        };
      });

      return {
        tenant_code: tenant,
        clinic_name: ctx.tenant?.name,
        permissions,
        platform_defaults: platformDefaults,
        clinic_overrides: clinicOverrides
      };
    });

    // Cập nhật quyền AI cho phòng khám
    r.post('/api/ai/permissions', ['owner', 'admin'], async (q) => {
      const tenant = ctx.tenant?.code;
      const toolName = q.body?.tool;
      const allowedRoles = q.body?.allowed_roles;
      const requiresConfirmation = q.body?.requires_confirmation !== false;
      const canWrite = q.body?.can_write === true;

      if (!toolName) fail(400, 'Thiếu tên công cụ');
      if (!Array.isArray(allowedRoles)) fail(400, 'allowed_roles phải là mảng');

      // Kiểm tra tool tồn tại
      const allTools = aiTools(ctx);
      if (!allTools.some(t => t.name === toolName)) fail(400, 'Công cụ không tồn tại');

      // Kiểm tra xem có override cũ không
      const existing = db.get('SELECT id FROM ai_permission_overrides WHERE tenant_code = ? AND tool_name = ?', tenant, toolName);

      if (existing) {
        // Cập nhật override
        db.update('ai_permission_overrides', { id: existing.id }, {
          allowed_roles: JSON.stringify(allowedRoles),
          requires_confirmation: requiresConfirmation ? 1 : 0,
          can_write: canWrite ? 1 : 0,
          updated_at: new Date().toISOString(),
          updated_by: q.user.username
        });
      } else {
        // Tạo mới override
        db.insert('ai_permission_overrides', {
          tenant_code: tenant,
          tool_name: toolName,
          allowed_roles: JSON.stringify(allowedRoles),
          requires_confirmation: requiresConfirmation ? 1 : 0,
          can_write: canWrite ? 1 : 0,
          created_at: new Date().toISOString(),
          created_by: q.user.username,
          updated_at: new Date().toISOString(),
          updated_by: q.user.username
        });
      }

      q.audit('update', 'ai_permission', toolName, {
        allowed_roles: allowedRoles,
        requires_confirmation: requiresConfirmation,
        can_write: canWrite
      });

      return { ok: true };
    });

    // Xóa override (trở về default)
    r.del('/api/ai/permissions/:tool', ['owner', 'admin'], (q) => {
      const tenant = ctx.tenant?.code;
      const toolName = q.params.tool;

      db.exec('DELETE FROM ai_permission_overrides WHERE tenant_code = ? AND tool_name = ?', tenant, toolName);

      q.audit('delete', 'ai_permission', toolName, null);

      return { ok: true };
    });

    // API cho admin nền tảng quản lý quyền mặc định
    r.get('/api/admin/ai/permissions/defaults', ['owner', 'admin'], (q) => {
      if (q.user.roles.includes('owner') && ctx.tenant?.code === 'platform') {
        return db.all('SELECT * FROM ai_permission_defaults ORDER BY tool_name');
      }
      fail(403, 'Chỉ admin nền tảng mới có quyền này');
    });

    r.post('/api/admin/ai/permissions/defaults', ['owner', 'admin'], (q) => {
      if (!(q.user.roles.includes('owner') && ctx.tenant?.code === 'platform')) {
        fail(403, 'Chỉ admin nền tảng mới có quyền này');
      }

      const toolName = q.body?.tool;
      const allowedRoles = q.body?.allowed_roles;
      const requiresConfirmation = q.body?.requires_confirmation !== false;
      const canWrite = q.body?.can_write === true;
      const priority = q.body?.priority || 100;

      if (!toolName) fail(400, 'Thiếu tên công cụ');
      if (!Array.isArray(allowedRoles)) fail(400, 'allowed_roles phải là mảng');

      const existing = db.get('SELECT id FROM ai_permission_defaults WHERE tool_name = ? AND tenant_code IS NULL', toolName);

      if (existing) {
        db.update('ai_permission_defaults', { id: existing.id }, {
          allowed_roles: JSON.stringify(allowedRoles),
          requires_confirmation: requiresConfirmation ? 1 : 0,
          can_write: canWrite ? 1 : 0,
          priority,
          updated_at: new Date().toISOString()
        });
      } else {
        db.insert('ai_permission_defaults', {
          tool_name: toolName,
          allowed_roles: JSON.stringify(allowedRoles),
          requires_confirmation: requiresConfirmation ? 1 : 0,
          can_write: canWrite ? 1 : 0,
          priority,
          tenant_code: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        });
      }

      return { ok: true };
    });
  },
};

// Helper để kiểm tra quyền AI
function checkAiPermission(q, toolName, action = 'use', ctx = q.ctx) {
  if (!ctx?.db) throw new Error('Thiếu ngữ cảnh phòng khám để kiểm tra quyền AI');
  const db = ctx.db;
  const tenant = ctx.tenant?.code;
  const userRoles = q.user.roles || [];

  // 1. Tìm quyền cho tool này
  // Ưu tiên: clinic override -> platform default -> hardcoded default

  let allowedRoles = [];
  let requiresConfirm = true;
  let canWrite = false;

  // Tìm clinic override
  const override = db.get(`
    SELECT allowed_roles, requires_confirmation, can_write
    FROM ai_permission_overrides
    WHERE tenant_code = ? AND tool_name = ?`, tenant, toolName);

  if (override) {
    allowedRoles = JSON.parse(override.allowed_roles || '[]');
    requiresConfirm = override.requires_confirmation === 1;
    canWrite = override.can_write === 1;
  } else {
    // Tìm platform default
    const platformDefault = db.get(`
      SELECT allowed_roles, requires_confirmation, can_write
      FROM ai_permission_defaults
      WHERE tool_name = ? AND (tenant_code IS NULL OR tenant_code = ?)
      ORDER BY priority LIMIT 1`, toolName, tenant);

    if (platformDefault) {
      allowedRoles = JSON.parse(platformDefault.allowed_roles || '[]');
      requiresConfirm = platformDefault.requires_confirmation === 1;
      canWrite = platformDefault.can_write === 1;
    } else {
      // Hardcoded default (dự phòng)
      allowedRoles = ['owner', 'admin', 'manager', 'doctor'];
      requiresConfirm = true;
      canWrite = false;
    }
  }

  // 2. Kiểm tra quyền
  const hasPermission = allowedRoles.includes('*') || allowedRoles.some(role => userRoles.includes(role));
  if (!hasPermission) {
    throw new Error(`Bạn không có quyền sử dụng công cụ AI "${toolName}"`);
  }

  // 3. Kiểm tra action viết
  if (action === 'write' && !canWrite) {
    throw new Error(`Công cụ AI "${toolName}" không cho phép viết dữ liệu`);
  }

  return {
    allowed: true,
    requires_confirmation: requiresConfirm,
    can_write: canWrite,
    allowed_roles: allowedRoles
  };
}

module.exports.checkAiPermission = checkAiPermission;