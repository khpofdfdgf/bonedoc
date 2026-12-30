'use strict';
// AI Agent với approval workflow, comparison view và 3 chế độ điều khiển
const L = require('../platform/modules/ai/lib');

const AI_MODE = {
  FULL_CONTROL: 'full_control',      // TOÀN QUYỀN: AI tự làm, không hỏi
  ASK_IMPORTANT: 'ask_important',    // Hỏi câu quan trọng: chỉ hỏi khi quan trọng
  ALWAYS_ASK: 'always_ask'           // Luôn hỏi: hỏi trước mỗi tình huống
};

const ACTION_TYPE = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  READ: 'read',
  NAVIGATE: 'navigate',
  SYSTEM: 'system'
};

// core/db.js chỉ cung cấp run/get/all/exec. Hai helper này giữ identifier cố định
// trong module, còn giá trị luôn đi qua prepared statement.
const quoteId = (name) => '"' + String(name).replace(/"/g, '""') + '"';
const bindValue = (value) => value === undefined ? null : value;

function insertRow(db, table, row) {
  const cols = Object.keys(row);
  if (!cols.length) throw new Error('Thiếu dữ liệu để thêm');
  const sql = `INSERT INTO ${quoteId(table)} (${cols.map(quoteId).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`;
  return db.run(sql, ...cols.map((col) => bindValue(row[col]))).id;
}

function updateRow(db, table, where, row) {
  const cols = Object.keys(row);
  const whereCols = Object.keys(where);
  if (!whereCols.length) throw new Error('Thiếu điều kiện cập nhật');
  if (!cols.length) return { changes: 0, id: 0 };
  const setSql = cols.map((col) => `${quoteId(col)} = ?`).join(', ');
  const whereSql = whereCols.map((col) => `${quoteId(col)} = ?`).join(' AND ');
  const values = [
    ...cols.map((col) => bindValue(row[col])),
    ...whereCols.map((col) => bindValue(where[col])),
  ];
  return db.run(`UPDATE ${quoteId(table)} SET ${setSql} WHERE ${whereSql}`, ...values);
}

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS user_settings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      key TEXT NOT NULL,
      value TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_id, key)
    );
    CREATE INDEX IF NOT EXISTS ix_user_settings_user ON user_settings(user_id);

    CREATE TABLE IF NOT EXISTS ai_pending_actions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_code TEXT,
      user_id INTEGER,
      username TEXT,
      user_roles TEXT,
      mode TEXT,
      type TEXT,
      tool TEXT,
      target_type TEXT,
      target_id INTEGER,
      old_data TEXT,
      new_data TEXT,
      description TEXT,
      risk_level TEXT,
      status TEXT NOT NULL DEFAULT 'pending_approval',
      needs_approval INTEGER NOT NULL DEFAULT 0,
      approved_by TEXT,
      approved_at TEXT,
      rejected_by TEXT,
      rejected_at TEXT,
      rejection_reason TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      executed_at TEXT,
      execution_result TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_ai_pending_actions_queue
      ON ai_pending_actions(tenant_code, status, created_at);
    CREATE INDEX IF NOT EXISTS ix_ai_pending_actions_user
      ON ai_pending_actions(tenant_code, user_id, created_at);
  `);
}

module.exports = {
  name: 'ai-agent',
  migrate,
  menu: [
    { key: 'ai_agent', label: 'AI Agent', roles: '*', icon: 'robot', group: 'ai', order: 4 },
    { key: 'ai_approvals', label: 'Duyệt thao tác AI', roles: ['owner', 'admin', 'manager'], icon: 'check', group: 'ai', order: 5 },
  ],
  routes(r, ctx) {
    const { db, fail } = ctx;
    const svc = () => ctx.platform?.services?.ai || fail(503, 'Dịch vụ AI chưa sẵn sàng');

    // Lấy chế độ AI của user
    function getAiMode(q) {
      const setting = db.get(`
        SELECT value FROM user_settings
        WHERE user_id = ? AND key = 'ai.mode'
      `, q.user.id);

      if (setting) return setting.value;

      // Default: ASK_IMPORTANT
      insertRow(db, 'user_settings', {
        user_id: q.user.id,
        key: 'ai.mode',
        value: AI_MODE.ASK_IMPORTANT,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });

      return AI_MODE.ASK_IMPORTANT;
    }

    // Lưu chế độ AI
    function setAiMode(q, mode) {
      if (!Object.values(AI_MODE).includes(mode)) {
        fail(400, 'Chế độ không hợp lệ');
      }

      const existing = db.get(`
        SELECT id FROM user_settings
        WHERE user_id = ? AND key = 'ai.mode'
      `, q.user.id);

      if (existing) {
        updateRow(db, 'user_settings', { id: existing.id }, {
          value: mode,
          updated_at: new Date().toISOString()
        });
      } else {
        insertRow(db, 'user_settings', {
          user_id: q.user.id,
          key: 'ai.mode',
          value: mode,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        });
      }

      return { ok: true, mode };
    }

    // Tạo pending action với comparison data
    function createPendingAction(q, actionData) {
      const {
        type,           // CREATE, UPDATE, DELETE, etc
        tool,           // Tên tool AI
        target_type,    // Loại đích: 'patient', 'clinical_note', 'prescription', 'knowledge', etc
        target_id,      // ID của đích (null nếu tạo mới)
        old_data,       // Dữ liệu cũ (cho UPDATE/DELETE)
        new_data,       // Dữ liệu mới (cho CREATE/UPDATE)
        description,    // Mô tả ngắn
        risk_level,     // 'low', 'medium', 'high'
        requires_approval // Có cần approval không (dựa trên mode)
      } = actionData;

      const mode = getAiMode(q);
      const needsApproval = requires_approval ||
        (mode === AI_MODE.ALWAYS_ASK) ||
        (mode === AI_MODE.ASK_IMPORTANT && risk_level === 'high');

      const pending = {
        tenant_code: ctx.tenant?.code,
        user_id: q.user.id,
        username: q.user.username,
        user_roles: JSON.stringify(q.user.roles || []),
        mode,
        type,
        tool,
        target_type,
        target_id,
        old_data: old_data ? JSON.stringify(old_data) : null,
        new_data: new_data ? JSON.stringify(new_data) : null,
        description,
        risk_level,
        status: needsApproval ? 'pending_approval' : 'auto_approved',
        needs_approval: needsApproval ? 1 : 0,
        approved_by: null,
        approved_at: null,
        rejected_by: null,
        rejected_at: null,
        rejection_reason: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };

      const id = insertRow(db, 'ai_pending_actions', pending);

      // Nếu không cần approval, tự động thực hiện
      if (!needsApproval) {
        return executeAction(q, { ...pending, id });
      }

      return {
        pending_id: id,
        needs_approval: true,
        message: 'Cần được duyệt trước khi thực hiện'
      };
    }

    // Thực hiện action đã được approve
    function executeAction(q, pending) {
      const { type, target_type, target_id, new_data, old_data } = pending;
      const newDataObj = new_data ? JSON.parse(new_data) : null;
      const oldDataObj = old_data ? JSON.parse(old_data) : null;

      let result;

      switch (target_type) {
        case 'clinical_note':
          if (type === ACTION_TYPE.CREATE) {
            const note = {
              patient_id: newDataObj.patient_ref,
              branch_id: q.scope.defaultBranchId,
              chief_complaint: newDataObj.chief_complaint || '',
              history: newDataObj.history || '',
              examination: newDataObj.examination || '',
              assessment: newDataObj.assessment || '',
              plan: newDataObj.plan || '',
              created_by: q.user.username,
              created_by_user_id: q.user.id
            };
            const id = insertRow(db, 'clinical_notes', note);
            result = { ok: true, id, ...note };
          } else if (type === ACTION_TYPE.UPDATE) {
            const updates = {};
            if (newDataObj.chief_complaint !== undefined) updates.chief_complaint = newDataObj.chief_complaint;
            if (newDataObj.history !== undefined) updates.history = newDataObj.history;
            if (newDataObj.examination !== undefined) updates.examination = newDataObj.examination;
            if (newDataObj.assessment !== undefined) updates.assessment = newDataObj.assessment;
            if (newDataObj.plan !== undefined) updates.plan = newDataObj.plan;

            updateRow(db, 'clinical_notes', { id: target_id }, updates);
            result = { ok: true, updates: Object.keys(updates) };
          }
          break;

        case 'prescription':
          if (type === ACTION_TYPE.CREATE) {
            const pres = {
              patient_id: newDataObj.patient_ref,
              branch_id: q.scope.defaultBranchId,
              diagnosis_icd: newDataObj.diagnosis_icd || '',
              diagnosis_text: newDataObj.diagnosis_text || '',
              status: 'draft',
              created_by: q.user.username,
              created_by_user_id: q.user.id
            };
            const presId = insertRow(db, 'prescriptions', pres);

            if (newDataObj.items && Array.isArray(newDataObj.items)) {
              for (const item of newDataObj.items) {
                insertRow(db, 'prescription_items', {
                  prescription_id: presId,
                  drug_id: item.drug_ref,
                  dose: item.dose,
                  frequency: item.frequency || '',
                  days: item.days || 0,
                  instructions: item.instructions || ''
                });
              }
            }
            result = { ok: true, id: presId, ...pres };
          } else if (type === ACTION_TYPE.UPDATE) {
            const updates = {};
            if (newDataObj.diagnosis_icd !== undefined) updates.diagnosis_icd = newDataObj.diagnosis_icd;
            if (newDataObj.diagnosis_text !== undefined) updates.diagnosis_text = newDataObj.diagnosis_text;

            updateRow(db, 'prescriptions', { id: target_id }, updates);
            result = { ok: true, updates: Object.keys(updates) };
          }
          break;

        case 'knowledge':
          if (type !== ACTION_TYPE.DELETE && (!newDataObj || typeof newDataObj !== 'object')) fail(400, 'Thiếu dữ liệu tri thức');
          if (type === ACTION_TYPE.CREATE) {
            const scope = newDataObj.scope === 'global' ? 'global' : 'clinic';
            const category = svc().rag.categories?.[newDataObj.category] ? newDataObj.category : 'medical';
            if (!svc().canContribute(q.user.roles || [], scope, category)) fail(403, 'Bạn không có quyền thêm tri thức này');
            const doc = svc().addKnowledge({
              ...newDataObj,
              scope,
              category,
              tenant_code: ctx.tenant?.code,
              created_by: q.user.username
            });
            q.audit('create', 'ai_knowledge', doc.id, { title: doc.title, scope: doc.scope, category: doc.category, version: doc.version || 1, via: 'ai_agent' });
            result = { ok: true, document: doc };
          } else if (type === ACTION_TYPE.UPDATE) {
            const doc = svc().rag.get(target_id);
            if (!doc || (doc.scope === 'clinic' && doc.tenant_code !== ctx.tenant?.code)) fail(404, 'Không thấy tài liệu');
            if (!svc().canManageKnowledge(q.user.roles || [], q.user.username, doc)) fail(403, 'Không có quyền sửa tri thức này');
            const updates = {};
            if (newDataObj.title !== undefined) updates.title = newDataObj.title;
            if (newDataObj.body !== undefined) updates.body = newDataObj.body;
            if (newDataObj.category !== undefined) updates.category = newDataObj.category;
            if (newDataObj.audience !== undefined) updates.audience = newDataObj.audience;

            const updated = svc().rag.update(target_id, updates);
            q.audit('update', 'ai_knowledge', target_id, { version: updated.version, fields: Object.keys(updates), via: 'ai_agent' });
            result = { ok: true, updated };
          } else if (type === ACTION_TYPE.DELETE) {
            const doc = svc().rag.get(target_id);
            if (!doc || (doc.scope === 'clinic' && doc.tenant_code !== ctx.tenant?.code)) fail(404, 'Không thấy tài liệu');
            if (!svc().canManageKnowledge(q.user.roles || [], q.user.username, doc)) fail(403, 'Không có quyền xóa tri thức này');
            svc().rag.remove(target_id);
            q.audit('delete', 'ai_knowledge', target_id, { title: doc.title, scope: doc.scope, via: 'ai_agent' });
            result = { ok: true };
          }
          break;

        default:
          result = { ok: false, error: 'Loại đích không hỗ trợ' };
      }

      // Cập nhật trạng thái pending action
      updateRow(db, 'ai_pending_actions', { id: pending.id }, {
        status: 'executed',
        executed_at: new Date().toISOString(),
        execution_result: JSON.stringify(result)
      });

      // Audit log
      q.audit('ai_execute', `${target_type}_${type.toLowerCase()}`, target_id || 'new', {
        pending_id: pending.id,
        tool: pending.tool,
        mode: pending.mode
      });

      return result;
    }

    // API endpoints

    // Lấy chế độ AI hiện tại
    r.get('/api/ai/agent/mode', '*', (q) => {
      return { mode: getAiMode(q) };
    });

    // Cập nhật chế độ AI
    r.post('/api/ai/agent/mode', '*', (q) => {
      const mode = q.body?.mode;
      return setAiMode(q, mode);
    });

    // Tạo pending action
    r.post('/api/ai/agent/pending', '*', (q) => {
      const action = q.body;
      return createPendingAction(q, action);
    });

    // Lấy danh sách pending actions cần duyệt
    r.get('/api/ai/agent/pending', ['owner', 'admin', 'manager'], (q) => {
      const status = q.query.status || 'pending_approval';
      const limit = Math.min(Number(q.query.limit) || 50, 100);
      const offset = Number(q.query.offset) || 0;

      const rows = db.all(`
        SELECT * FROM ai_pending_actions
        WHERE tenant_code = ? AND status = ?
        ORDER BY created_at DESC
        LIMIT ? OFFSET ?
      `, ctx.tenant?.code, status, limit, offset);

      return {
        items: rows.map(row => ({
          ...row,
          old_data: row.old_data ? JSON.parse(row.old_data) : null,
          new_data: row.new_data ? JSON.parse(row.new_data) : null,
          user_roles: row.user_roles ? JSON.parse(row.user_roles) : []
        })),
        total: db.get(`SELECT COUNT(*) as count FROM ai_pending_actions WHERE tenant_code = ? AND status = ?`,
          ctx.tenant?.code, status)?.count || 0
      };
    });

    // Lấy pending action cụ thể
    r.get('/api/ai/agent/pending/:id', '*', (q) => {
      const id = Number(q.params.id);
      const row = db.get(`
        SELECT * FROM ai_pending_actions
        WHERE id = ? AND tenant_code = ?
      `, id, ctx.tenant?.code);

      if (!row) fail(404, 'Không tìm thấy action');

      // Kiểm tra quyền: user tạo hoặc admin/owner/manager
      const isOwner = row.user_id === q.user.id;
      const isManager = ['owner', 'admin', 'manager'].some(r => (q.user.roles || []).includes(r));

      if (!isOwner && !isManager) {
        fail(403, 'Không có quyền xem action này');
      }

      return {
        ...row,
        old_data: row.old_data ? JSON.parse(row.old_data) : null,
        new_data: row.new_data ? JSON.parse(row.new_data) : null,
        user_roles: row.user_roles ? JSON.parse(row.user_roles) : []
      };
    });

    // Duyệt action
    r.post('/api/ai/agent/pending/:id/approve', ['owner', 'admin', 'manager'], (q) => {
      const id = Number(q.params.id);
      const row = db.get('SELECT * FROM ai_pending_actions WHERE id = ? AND tenant_code = ?', id, ctx.tenant?.code);

      if (!row) fail(404, 'Không tìm thấy action');
      if (row.status !== 'pending_approval') {
        fail(400, 'Action không ở trạng thái chờ duyệt');
      }

      // Cập nhật trạng thái
      updateRow(db, 'ai_pending_actions', { id }, {
        status: 'approved',
        approved_by: q.user.username,
        approved_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });

      // Thực hiện action
      const result = executeAction(q, row);

      // Audit log
      q.audit('ai_approve', 'pending_action', id, {
        action_type: row.type,
        target_type: row.target_type,
        target_id: row.target_id
      });

      return { ok: true, result };
    });

    // Từ chối action
    r.post('/api/ai/agent/pending/:id/reject', ['owner', 'admin', 'manager'], (q) => {
      const id = Number(q.params.id);
      const reason = q.body?.reason || 'Không có lý do';

      const row = db.get('SELECT * FROM ai_pending_actions WHERE id = ? AND tenant_code = ?', id, ctx.tenant?.code);

      if (!row) fail(404, 'Không tìm thấy action');
      if (row.status !== 'pending_approval') {
        fail(400, 'Action không ở trạng thái chờ duyệt');
      }

      // Cập nhật trạng thái
      updateRow(db, 'ai_pending_actions', { id }, {
        status: 'rejected',
        rejected_by: q.user.username,
        rejected_at: new Date().toISOString(),
        rejection_reason: reason,
        updated_at: new Date().toISOString()
      });

      // Audit log
      q.audit('ai_reject', 'pending_action', id, {
        action_type: row.type,
        target_type: row.target_type,
        reason
      });

      return { ok: true };
    });

    // Lấy lịch sử actions
    r.get('/api/ai/agent/history', '*', (q) => {
      const limit = Math.min(Number(q.query.limit) || 20, 50);
      const offset = Number(q.query.offset) || 0;
      const userOnly = q.query.user_only === 'true';

      let where = 'tenant_code = ?';
      let params = [ctx.tenant?.code];

      if (userOnly) {
        where += ' AND user_id = ?';
        params.push(q.user.id);
      }

      const rows = db.all(`
        SELECT id, type, tool, target_type, target_id, description,
               status, risk_level, needs_approval,
               approved_by, rejected_by, rejection_reason,
               created_at, executed_at
        FROM ai_pending_actions
        WHERE ${where}
        ORDER BY created_at DESC
        LIMIT ? OFFSET ?
      `, ...params, limit, offset);

      const total = db.get(`SELECT COUNT(*) as count FROM ai_pending_actions WHERE ${where}`, ...params)?.count || 0;

      return { items: rows, total };
    });

    // Comparison endpoint: so sánh old/new data
    r.get('/api/ai/agent/compare/:id', '*', (q) => {
      const id = Number(q.params.id);
      const row = db.get('SELECT * FROM ai_pending_actions WHERE id = ? AND tenant_code = ?', id, ctx.tenant?.code);

      if (!row) fail(404, 'Không tìm thấy action');

      // Kiểm tra quyền
      const isOwner = row.user_id === q.user.id;
      const isManager = ['owner', 'admin', 'manager'].some(r => (q.user.roles || []).includes(r));

      if (!isOwner && !isManager) {
        fail(403, 'Không có quyền xem action này');
      }

      const oldData = row.old_data ? JSON.parse(row.old_data) : null;
      const newData = row.new_data ? JSON.parse(row.new_data) : null;

      // Tạo comparison data
      let comparison = null;

      if (oldData && newData && row.type === ACTION_TYPE.UPDATE) {
        comparison = {
          changed_fields: [],
          added_fields: [],
          removed_fields: []
        };

        // So sánh từng field
        const allKeys = new Set([
          ...Object.keys(oldData),
          ...Object.keys(newData)
        ]);

        for (const key of allKeys) {
          const oldVal = oldData[key];
          const newVal = newData[key];

          if (oldVal === undefined && newVal !== undefined) {
            comparison.added_fields.push({ field: key, new_value: newVal });
          } else if (newVal === undefined && oldVal !== undefined) {
            comparison.removed_fields.push({ field: key, old_value: oldVal });
          } else if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
            comparison.changed_fields.push({
              field: key,
              old_value: oldVal,
              new_value: newVal
            });
          }
        }
      }

      return {
        action: {
          id: row.id,
          type: row.type,
          tool: row.tool,
          target_type: row.target_type,
          target_id: row.target_id,
          description: row.description,
          risk_level: row.risk_level,
          status: row.status,
          created_at: row.created_at
        },
        old_data: oldData,
        new_data: newData,
        comparison,
        can_approve: isManager && row.status === 'pending_approval',
        can_reject: isManager && row.status === 'pending_approval',
        can_view: true
      };
    });
  },
};

// Helper function để tạo pending action từ tool call
function createAiAgentAction(ctx, toolCallData) {
  const { db } = ctx;
  const { q, name: tool, args, result, type } = toolCallData;

  // Xác định target_type dựa trên tool name
  let target_type, risk_level, action_type;

  if (tool === 'create_clinical_note' || tool === 'update_clinical_note') {
    target_type = 'clinical_note';
    risk_level = 'high';
    action_type = tool.startsWith('create_') ? ACTION_TYPE.CREATE : ACTION_TYPE.UPDATE;
  } else if (tool === 'create_prescription' || tool === 'update_prescription') {
    target_type = 'prescription';
    risk_level = 'high';
    action_type = tool.startsWith('create_') ? ACTION_TYPE.CREATE : ACTION_TYPE.UPDATE;
  } else if (tool === 'add_knowledge') {
    target_type = 'knowledge';
    risk_level = 'medium';
    action_type = ACTION_TYPE.CREATE;
  } else if (tool === 'patient_lookup') {
    target_type = 'patient';
    risk_level = 'low';
    action_type = ACTION_TYPE.READ;
  } else {
    target_type = 'system';
    risk_level = 'low';
    action_type = ACTION_TYPE.SYSTEM;
  }

  // Tạo description
  const description = `${tool}: ${args?.query || args?.title || args?.chief_complaint || 'Thao tác AI'}`;

  // Tạo pending action
  const actionData = {
    type: action_type,
    tool,
    target_type,
    target_id: args?.patient_ref || args?.note_ref || args?.prescription_ref || null,
    old_data: null, // Sẽ được điền sau khi có data cũ
    new_data: args,
    description,
    risk_level,
    requires_approval: risk_level === 'high' || tool.includes('create_') || tool.includes('update_')
  };

  return actionData;
}

module.exports.AI_MODE = AI_MODE;
module.exports.ACTION_TYPE = ACTION_TYPE;
module.exports.createAiAgentAction = createAiAgentAction;