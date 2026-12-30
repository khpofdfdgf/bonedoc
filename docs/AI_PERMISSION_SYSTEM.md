# Hệ thống phân quyền AI - Bonedoc

## Tổng quan

AI có khả năng làm mọi việc mà con người có thể làm trong phần mềm, **trừ mục tài khoản**. Hệ thống phân quyền hoạt động trên 2 cấp:

1. **Phân quyền mặc định từ admin nền tảng** - áp dụng cho tất cả phòng khám
2. **Phân quyền tùy chỉnh của từng phòng khám** - ghi đè quyền mặc định

## Database Schema

### 1. `ai_permission_defaults` - Quyền mặc định từ nền tảng
```sql
CREATE TABLE ai_permission_defaults (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tool_name TEXT NOT NULL,           -- Tên công cụ AI (knowledge_search, create_clinical_note, ...)
  allowed_roles TEXT NOT NULL,       -- JSON array ['owner','admin','doctor',...]
  requires_confirmation INTEGER DEFAULT 1, -- 1 = cần xác nhận trước khi thực hiện
  can_write INTEGER DEFAULT 0,       -- 1 = có thể viết dữ liệu
  priority INTEGER DEFAULT 100,      -- Ưu tiên (thấp hơn = ưu tiên cao hơn)
  tenant_code TEXT,                  -- NULL = áp dụng cho tất cả, hoặc mã tenant cụ thể
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

### 2. `ai_permission_overrides` - Quyền tùy chỉnh phòng khám
```sql
CREATE TABLE ai_permission_overrides (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_code TEXT NOT NULL,         -- Mã phòng khám
  tool_name TEXT NOT NULL,           -- Tên công cụ AI
  allowed_roles TEXT NOT NULL,       -- JSON array ['owner','admin','doctor',...]
  requires_confirmation INTEGER DEFAULT 1,
  can_write INTEGER DEFAULT 0,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,          -- Username người tạo
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  UNIQUE(tenant_code, tool_name)
);
```

### 3. `tenant_settings` - Cài đặt AI của phòng khám
```sql
-- Thêm vào existing tenant_settings:
-- key: 'ai.disabled' value: 'true'/'false' (tắt/bật AI hoàn toàn)
-- key: 'ai.confirmation_required' value: 'true'/'false'
```

## Luồng kiểm tra quyền

```
User request AI tool → Check permission flow:
1. AI bị tắt hoàn toàn trong phòng khám? → Lỗi
2. Tìm quyền clinic override → Nếu có, dùng quyền này
3. Tìm quyền platform default → Nếu có, dùng quyền này
4. Dùng hardcoded default → ['owner','admin','manager','doctor']
5. Kiểm tra user có role trong allowed_roles? → Lỗi nếu không
6. Kiểm tra action 'write' vs can_write → Lỗi nếu không được phép
7. Kiểm tra requires_confirmation → Tạo pending nếu cần
8. Thực hiện action
```

## API Endpoints

### 1. Xem quyền AI của phòng khám
```
GET /api/ai/permissions
Role: owner, admin, manager
```
Trả về:
- Danh sách tất cả tools AI
- Quyền hiện tại cho mỗi tool (clinic override, platform default, hoặc default)
- User có quyền dùng tool không

### 2. Cập nhật quyền AI cho phòng khám
```
POST /api/ai/permissions
Body: { tool, allowed_roles, requires_confirmation, can_write }
Role: owner, admin
```
Tạo hoặc cập nhật clinic override

### 3. Xóa override (dùng platform default)
```
DELETE /api/ai/permissions/:tool
Role: owner, admin
```

### 4. Admin nền tảng quản lý quyền mặc định
```
GET /api/admin/ai/permissions/defaults
POST /api/admin/ai/permissions/defaults
Role: owner (với tenant_code = 'platform')
```

## Integration với hệ thống AI hiện có

### 1. Sửa `ai.js` để dùng permission system
```javascript
// Thay vì TOOL_ROLE cố định, kiểm tra qua checkAiPermission
if (name === 'patient_lookup') {
  const perm = checkAiPermission(q, 'patient_lookup', 'read');
  if (!perm.allowed) fail(403, 'Không có quyền');
  // ... thực hiện
}
```

### 2. Permission cho từng loại tool

#### Tools đọc dữ liệu (can_write = false)
- `knowledge_search` - Tìm tri thức
- `clinic_info` - Thông tin phòng khám
- `drug_lookup` - Tra thuốc
- `patient_lookup` - Tìm bệnh nhân
- `my_work` - Việc hôm nay
- `web_search` - Tìm internet
- `web_fetch` - Đọc trang web

#### Tools viết dữ liệu (can_write = true)
- `add_knowledge` - Thêm tri thức
- `create_clinical_note` - Tạo ghi chú lâm sàng
- `update_clinical_note` - Sửa ghi chú lâm sàng
- `create_prescription` - Kê đơn thuốc
- `update_prescription` - Sửa đơn thuốc
- `open_page` - Mở trang (hành động UI)

## Quyền mặc định đề xuất

### Platform defaults (admin nền tảng thiết lập)
```json
[
  {
    "tool_name": "knowledge_search",
    "allowed_roles": ["*"],
    "requires_confirmation": 0,
    "can_write": 0,
    "priority": 10
  },
  {
    "tool_name": "patient_lookup",
    "allowed_roles": ["doctor", "nurse", "receptionist", "manager", "admin", "owner"],
    "requires_confirmation": 1,
    "can_write": 0,
    "priority": 20
  },
  {
    "tool_name": "create_clinical_note",
    "allowed_roles": ["doctor", "nurse"],
    "requires_confirmation": 1,
    "can_write": 1,
    "priority": 30
  }
]
```

## Giao diện quản lý

### 1. Tab "Phân quyền AI" trong menu AI
- Danh sách tools với toggle quyền
- Chọn roles được phép dùng
- Toggle "Cần xác nhận"
- Toggle "Cho phép viết"
- Nút "Reset về mặc định"

### 2. View cho manager
- Chỉ xem, không sửa
- Xem được ai có quyền gì

### 3. Admin nền tảng
- Quản lý quyền mặc định cho tất cả phòng khám
- Có thể set per-tenant defaults

## Bảo mật

### 1. AI không bao giờ được:
- Truy cập mục tài khoản (user management)
- Thay đổi password
- Xem thông tin đăng nhập
- Truy cập audit logs

### 2. Data isolation
- AI chỉ thấy dữ liệu trong scope của phòng khám hiện tại
- Không cross-tenant access
- Ẩn danh dữ liệu bệnh nhân khi cần

### 3. Audit logging
- Tất cả AI actions đều ghi audit log
- Ghi rõ user, tool, action, timestamp
- Có thể trace lại mọi thao tác AI

## Migration

### Bước 1: Tạo tables
```sql
-- Chạy khi khởi tạo database mới
```

### Bước 2: Seed platform defaults
```sql
-- Admin nền tảng thiết lập quyền mặc định
```

### Bước 3: Update ai.js
- Thay TOOL_ROLE bằng checkAiPermission
- Thêm menu item "Phân quyền AI"

### Bước 4: Tạo giao diện quản lý
- Page adm_permissions_ai.jsx
- Integration với existing permission UI

---
*Cập nhật lần cuối: 2026-12-25*
*Phiên bản: 1.0 - AI Permission System*