#!/usr/bin/env node
'use strict';
// Migration script: tạo tables phân quyền AI và seed data mặc định
const fs = require('fs');
const path = require('path');

const DB_PATH = process.argv[2] || 'U:\\baichientruong\\data\\bonedoc.db';

if (!fs.existsSync(DB_PATH)) {
  console.error('Database not found:', DB_PATH);
  process.exit(1);
}

const sqlite3 = require('sqlite3');
const db = new sqlite3.Database(DB_PATH);

console.log('Creating AI permission tables...');

const SQL = `
-- 1. Bảng quyền mặc định từ nền tảng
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

-- 2. Bảng quyền tùy chỉnh phòng khám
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

-- 3. Thêm cài đặt AI vào tenant_settings (nếu chưa có)
INSERT OR IGNORE INTO tenant_settings (tenant_code, key, value, description)
VALUES
  ('*', 'ai.disabled', 'false', 'Tắt/bật AI hoàn toàn trong phòng khám'),
  ('*', 'ai.confirmation_required', 'true', 'AI luôn cần xác nhận trước khi thực hiện'),
  ('*', 'ai.patient_context', 'true', 'Cho phép AI đọc dữ liệu bệnh nhân'),
  ('*', 'ai.clinical_write', 'true', 'Cho phép AI viết hồ sơ lâm sàng'),
  ('*', 'ai.internet_enabled', 'true', 'Cho phép AI tìm kiếm internet');
`;

// Seed data: quyền mặc định cho nền tảng
const SEED_DATA = `
-- Quyền mặc định cho tất cả phòng khám (tenant_code = NULL)
INSERT OR REPLACE INTO ai_permission_defaults (tool_name, allowed_roles, requires_confirmation, can_write, priority, tenant_code) VALUES
-- Tools đọc dữ liệu - tất cả nhân viên được dùng
('knowledge_search', '["*"]', 0, 0, 10, NULL),
('clinic_info', '["*"]', 0, 0, 10, NULL),
('drug_lookup', '["*"]', 0, 0, 10, NULL),
('web_search', '["*"]', 0, 0, 10, NULL),
('web_fetch', '["*"]', 0, 0, 10, NULL),
('open_page', '["*"]', 0, 0, 10, NULL),

-- Tools đọc dữ liệu bệnh nhân - nhân viên y tế
('patient_lookup', '["doctor","nurse","receptionist","manager","admin","owner"]', 1, 0, 20, NULL),
('my_work', '["doctor","nurse","technician","pharmacist","receptionist","manager","admin","owner"]', 0, 0, 20, NULL),

-- Tools thêm tri thức - quản lý và chuyên môn
('add_knowledge', '["owner","admin","manager","doctor","pharmacist","accountant","hr"]', 1, 1, 30, NULL),

-- Tools lâm sàng - bác sĩ/y tá
('create_clinical_note', '["doctor","nurse"]', 1, 1, 40, NULL),
('update_clinical_note', '["doctor","nurse"]', 1, 1, 40, NULL),

-- Tools đơn thuốc - bác sĩ/dược sĩ
('create_prescription', '["doctor","pharmacist"]', 1, 1, 50, NULL),
('update_prescription', '["doctor","pharmacist"]', 1, 1, 50, NULL);
`;

db.serialize(() => {
  console.log('Executing SQL...');

  // Tạo tables
  db.exec(SQL, (err) => {
    if (err) {
      console.error('Error creating tables:', err.message);
      process.exit(1);
    }
    console.log('✓ Tables created');

    // Seed data
    db.exec(SEED_DATA, (seedErr) => {
      if (seedErr) {
        console.error('Error seeding data:', seedErr.message);
        process.exit(1);
      }
      console.log('✓ Seed data inserted');

      // Verify
      db.all('SELECT tool_name, allowed_roles FROM ai_permission_defaults WHERE tenant_code IS NULL ORDER BY priority', (verifyErr, rows) => {
        if (verifyErr) {
          console.error('Error verifying:', verifyErr.message);
          process.exit(1);
        }

        console.log('\nAI Permission Defaults created:');
        console.log('================================');
        rows.forEach(row => {
          console.log(`• ${row.tool_name.padEnd(25)} -> ${row.allowed_roles}`);
        });

        db.close();
        console.log('\n✓ Migration completed successfully');
        console.log(`Database: ${DB_PATH}`);
      });
    });
  });
});

db.on('error', (err) => {
  console.error('Database error:', err);
  process.exit(1);
});