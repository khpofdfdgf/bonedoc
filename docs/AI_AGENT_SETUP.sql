-- SQL Script: Tạo tables cho AI Agent

-- 1. Bảng ai_pending_actions - Lưu các action chờ duyệt/thực hiện
CREATE TABLE IF NOT EXISTS ai_pending_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_code TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  username TEXT NOT NULL,
  user_roles TEXT NOT NULL, -- JSON array

  -- Chế độ AI lúc tạo action
  mode TEXT NOT NULL, -- 'full_control', 'ask_important', 'always_ask'

  -- Thông tin action
  type TEXT NOT NULL, -- 'create', 'update', 'delete', 'read', 'navigate', 'system'
  tool TEXT NOT NULL, -- Tên tool AI (create_clinical_note, etc)
  target_type TEXT NOT NULL, -- 'patient', 'clinical_note', 'prescription', 'knowledge', 'system'
  target_id INTEGER, -- ID của đích (null nếu tạo mới)

  -- Dữ liệu so sánh
  old_data TEXT, -- JSON data cũ (cho UPDATE/DELETE)
  new_data TEXT NOT NULL, -- JSON data mới (cho CREATE/UPDATE)

  -- Metadata
  description TEXT NOT NULL,
  risk_level TEXT NOT NULL, -- 'low', 'medium', 'high'

  -- Trạng thái approval
  status TEXT NOT NULL DEFAULT 'pending_approval', -- 'pending_approval', 'approved', 'rejected', 'auto_approved', 'executed'
  needs_approval INTEGER NOT NULL DEFAULT 1, -- 1 = cần duyệt, 0 = tự động

  -- Approval info
  approved_by TEXT,
  approved_at TEXT,
  rejected_by TEXT,
  rejected_at TEXT,
  rejection_reason TEXT,

  -- Execution info
  executed_at TEXT,
  execution_result TEXT, -- JSON kết quả thực hiện

  -- Timestamps
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

  -- Indexes
  INDEX idx_ai_pending_tenant_status (tenant_code, status),
  INDEX idx_ai_pending_user (user_id),
  INDEX idx_ai_pending_created (created_at)
);

-- 2. Bảng user_settings - Lưu chế độ AI của từng user
CREATE TABLE IF NOT EXISTS user_settings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(user_id, key)
);

-- 3. Thêm cài đặt mặc định cho AI agent
INSERT OR IGNORE INTO tenant_settings (tenant_code, key, value, description) VALUES
  ('*', 'ai.agent.enabled', 'true', 'Bật/tắt AI Agent'),
  ('*', 'ai.agent.default_mode', 'ask_important', 'Chế độ mặc định: full_control, ask_important, always_ask'),
  ('*', 'ai.agent.auto_approve_low_risk', 'true', 'Tự động duyệt actions có risk_level = low'),
  ('*', 'ai.agent.require_approval_high_risk', 'true', 'Luôn cần duyệt cho actions có risk_level = high'),
  ('*', 'ai.agent.retention_days', '90', 'Số ngày lưu lịch sử AI actions');

-- 4. Tạo view để dễ query
CREATE VIEW IF NOT EXISTS v_ai_actions_summary AS
SELECT
  a.id,
  a.tenant_code,
  a.username,
  a.user_roles,
  a.mode,
  a.type,
  a.tool,
  a.target_type,
  a.target_id,
  a.description,
  a.risk_level,
  a.status,
  a.needs_approval,
  a.approved_by,
  a.rejected_by,
  a.rejection_reason,
  a.created_at,
  a.executed_at,
  CASE
    WHEN a.status = 'executed' THEN 'Đã thực hiện'
    WHEN a.status = 'approved' THEN 'Đã duyệt'
    WHEN a.status = 'rejected' THEN 'Đã từ chối'
    WHEN a.status = 'pending_approval' THEN 'Chờ duyệt'
    WHEN a.status = 'auto_approved' THEN 'Tự động duyệt'
    ELSE a.status
  END as status_text,
  CASE
    WHEN a.risk_level = 'high' THEN 'Cao'
    WHEN a.risk_level = 'medium' THEN 'Trung bình'
    WHEN a.risk_level = 'low' THEN 'Thấp'
    ELSE a.risk_level
  END as risk_level_text
FROM ai_pending_actions a;

-- 5. Kiểm tra kết quả
SELECT 'AI Agent Tables created successfully' as result;

SELECT 'Tables created:' as section;
SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name LIKE '%ai%' OR name LIKE '%user_settings%'
ORDER BY type, name;

SELECT 'Default settings added:' as section;
SELECT key, value, description
FROM tenant_settings
WHERE key LIKE 'ai.agent.%';