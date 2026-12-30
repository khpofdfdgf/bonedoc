# AI Agent Features - Đã hoàn thành

## **Tính năng AI Agent giống như BVA**

### **1. Màn hình đối chiếu so sánh**
**File:** `U:\baichientruong\modules\ai-agent.js`
- API: `GET /api/ai/agent/compare/:id`
- Hiển thị thay đổi trước/sau side-by-side
- Phân tích từng field thay đổi:
  - `changed_fields`: Các field bị thay đổi
  - `added_fields`: Field mới được thêm
  - `removed_fields`: Field bị xóa
- Hiển thị old_data vs new_data

### **2. Nút đồng ý, duyệt**
**Approval workflow:**
- API approve: `POST /api/ai/agent/pending/:id/approve`
- API reject: `POST /api/ai/agent/pending/:id/reject`
- Trạng thái: `pending_approval` → `approved`/`rejected` → `executed`
- Audit logging cho mọi hành động

### **3. Chế độ 3 mức**
**AI_MODE constants:**
1. **TOÀN QUYỀN** (`full_control`)
   - AI tự làm, không hỏi
   - Tự động approve low/medium risk
   - Vẫn hỏi cho high risk (tùy cấu hình)

2. **Hỏi câu quan trọng** (`ask_important`)
   - Chỉ hỏi khi `risk_level = high`
   - Tự động cho low/medium risk
   - Mặc định

3. **Luôn hỏi trước mỗi tình huống** (`always_ask`)
   - Luôn cần approval
   - Cho mọi action, mọi risk level

**Risk levels:**
- `low`: Đọc dữ liệu, tìm kiếm
- `medium`: Thêm tri thức, chỉnh sửa nhỏ
- `high`: Tạo/sửa ghi chú lâm sàng, đơn thuốc

### **4. Database Tables**
**Tables tạo ra:**
1. **`ai_pending_actions`** - Actions chờ duyệt/thực hiện
   - Chứa old_data/new_data để so sánh
   - Lưu trạng thái approval
   - Ghi lại người duyệt/từ chối

2. **`user_settings`** - Cài đặt chế độ AI của user
   - Key: `ai.mode`
   - Values: `full_control`, `ask_important`, `always_ask`

### **5. API Endpoints**
**Quản lý chế độ:**
- `GET /api/ai/agent/mode` - Lấy chế độ hiện tại
- `POST /api/ai/agent/mode` - Cập nhật chế độ

**Pending actions:**
- `GET /api/ai/agent/pending` - Danh sách actions chờ duyệt
- `GET /api/ai/agent/pending/:id` - Chi tiết action
- `POST /api/ai/agent/pending/:id/approve` - Duyệt action
- `POST /api/ai/agent/pending/:id/reject` - Từ chối action

**Comparison view:**
- `GET /api/ai/agent/compare/:id` - So sánh old/new data

**Lịch sử:**
- `GET /api/ai/agent/history` - Lịch sử actions

### **6. Menu Items**
**Thêm vào hệ thống:**
1. **AI Agent** - Giao diện chính cho user
   - Role: Tất cả nhân viên (`*`)
   - Icon: `robot`
   - Order: 4

2. **Duyệt thao tác AI** - Cho quản lý
   - Role: `owner`, `admin`, `manager`
   - Icon: `check`
   - Order: 5

### **7. Tích hợp với hệ thống AI hiện có**
**Trong `ai.js`:**
1. **Kiểm tra permission** - Sử dụng `checkAiPermission`
2. **Tạo pending action** - Sử dụng `createAiAgentAction`
3. **Xử lý confirm** - Hỗ trợ `ai_agent_action`

**Flow mới:**
```
User request AI tool → Permission check → Create AI Agent action →
Check AI mode →
  - full_control: Auto approve (low/medium), Ask (high)
  - ask_important: Auto (low/medium), Ask (high)
  - always_ask: Always ask
→ Show comparison view → Approval workflow → Execute
```

### **8. Giao diện đề xuất**
**Tab AI Agent:**
1. **Mode selector** - 3 nút chế độ
2. **Action list** - Danh sách actions của user
3. **Pending approvals** - Actions chờ duyệt (cho manager)

**Comparison view:**
- Split screen: Left = Old data, Right = New data
- Highlight changed fields
- Diff view cho text changes
- Nút "Đồng ý", "Từ chối", "Xem chi tiết"

**Approval dashboard:**
- Table với các cột: User, Action, Risk, Created, Status
- Filter theo status, risk level, user
- Quick actions: Approve/Reject
- View comparison inline

### **9. Bảo mật & Audit**
**Audit logging:**
- Tất cả actions đều ghi audit
- Ghi rõ: user, mode, tool, action, target
- Approval/rejection với lý do

**Permission checks:**
- AI Agent chỉ xem actions của mình
- Manager xem tất cả actions trong phòng khám
- Chỉ manager duyệt actions

**Data privacy:**
- Ẩn danh dữ liệu bệnh nhân trong comparison
- Chỉ hiển thị data trong scope của user

### **10. SQL Setup**
**File:** `U:\baichientruong\docs\AI_AGENT_SETUP.sql`
- Tạo tables: `ai_pending_actions`, `user_settings`
- Thêm view: `v_ai_actions_summary`
- Seed default settings

### **11. Kết quả**
**AI bây giờ có:**
1. ✅ **Comparison view** - So sánh thay đổi trước/sau
2. ✅ **Approval workflow** - Nút đồng ý, duyệt
3. ✅ **3 chế độ điều khiển** - TOÀN QUYỀN, Hỏi quan trọng, Luôn hỏi
4. ✅ **Audit trail** - Theo dõi mọi hành động AI
5. ✅ **Permission-based** - Phân quyền theo role

**Tích hợp hoàn chỉnh với:**
- Hệ thống phân quyền AI
- Hệ thống AI hiện có
- Database platform
- Audit logging system

---
*Hoàn thành: 2026-12-25*
*Phiên bản: 1.0 - AI Agent System*