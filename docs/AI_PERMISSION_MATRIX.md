# Bảng cấp quyền AI - Bonedoc

## Quyền cơ bản

| Vai trò | Mô tả |
|---------|--------|
| **owner** | Chủ phòng khám: toàn quyền |
| **admin** | Quản trị viên: toàn quyền |
| **manager** | Quản lý: gần toàn quyền |
| **doctor** | Bác sĩ: quyền lâm sàng + đơn thuốc |
| **nurse** | Y tá: quyền lâm sàng cơ bản |
| **pharmacist** | Dược sĩ: quyền thuốc + đơn thuốc |
| **accountant** | Kế toán: quyền tài chính |
| **hr** | Nhân sự: quyền nhân sự |
| **technician** | Kỹ thuật viên: quyền xét nghiệm |
| **receptionist** | Lễ tân: quyền đăng ký |

## Công cụ AI (MCP tools)

| Công cụ | Mô tả | Vai trò được dùng |
|---------|--------|-------------------|
| **knowledge_search** | Tìm tri thức y khoa | Tất cả nhân viên |
| **clinic_info** | Thông tin phòng khám | Tất cả nhân viên |
| **drug_lookup** | Tra thuốc | Tất cả nhân viên |
| **patient_lookup** | Tìm bệnh nhân | doctor, nurse, receptionist, manager, admin, owner |
| **my_work** | Việc hôm nay của tôi | doctor, nurse, technician, pharmacist, receptionist, manager, owner, admin |
| **web_search** | Tìm trên internet | Tất cả nhân viên |
| **web_fetch** | Đọc trang web | Tất cả nhân viên |
| **add_knowledge** | Thêm tri thức | owner, admin, manager, doctor, pharmacist, accountant, hr |
| **open_page** | Mở trang trong app | Tất cả nhân viên |
| **create_clinical_note** | Tạo ghi chú lâm sàng | doctor, nurse |
| **update_clinical_note** | Sửa ghi chú lâm sàng | doctor, nurse |
| **create_prescription** | Kê đơn thuốc | doctor, pharmacist |
| **update_prescription** | Sửa đơn thuốc | doctor, pharmacist |

## Mức truy cập dữ liệu

| Loại dữ liệu | AI được xem | AI được sửa |
|--------------|-------------|-------------|
| **Thông tin phòng khám** | ✓ Toàn bộ | ✗ Chỉ quản lý |
| **Danh sách bệnh nhân** | ✓ Hạn chế (ẩn danh) | ✗ Chỉ nhân viên thủ công |
| **Hồ sơ bệnh nhân** | ✓ Chi tiết (ẩn danh) | ✗ Chỉ nhân viên thủ công |
| **Ghi chú lâm sàng** | ✓ Toàn bộ | ✓ AI có thể tạo/sửa (doctor, nurse) |
| **Đơn thuốc** | ✓ Toàn bộ | ✓ AI có thể tạo/sửa (doctor, pharmacist) |
| **Tri thức y khoa** | ✓ Toàn bộ | ✓ AI có thể thêm/sửa |
| **Dữ liệu tài chính** | ✗ Không xem | ✗ Không sửa |

## Tính năng AI thao tác thay bác sĩ

### 1. **Ghi chú lâm sàng**
- **AI có thể**: Tạo mới, chỉnh sửa, thêm triệu chứng, chẩn đoán, kế hoạch điều trị
- **Quyền**: doctor, nurse
- **Cơ chế**: Xác nhận trước khi lưu (confirmation pending)

### 2. **Đơn thuốc**
- **AI có thể**: Kê đơn mới, chỉnh sửa đơn, thêm/xóa thuốc
- **Quyền**: doctor, pharmacist
- **Cơ chế**: Xác nhận trước khi lưu (confirmation pending)

### 3. **Tri thức y khoa**
- **AI có thể**: Thêm tri thức mới, chỉnh sửa, sao chép, xóa
- **Quyền**: owner, admin, manager, doctor, pharmacist, accountant, hr
- **Cơ chế**: Sửa/xóa trực tiếp (có kiểm tra quyền)

### 4. **Tìm kiếm bệnh nhân**
- **AI có thể**: Tìm bệnh nhân theo tên/mã
- **Quyền**: doctor, nurse, receptionist, manager, admin, owner
- **Bảo mật**: Dữ liệu trả về ẩn danh (không tên đầy đủ, SĐT, CCCD)

## Cài đặt AI (Admin control)

| Cài đặt | Mặc định | Mô tả |
|---------|----------|--------|
| **patient_context** | ON | Cho phép AI đọc dữ liệu bệnh nhân |
| **clinical_write** | ON | Cho phép AI viết hồ sơ lâm sàng |
| **internet_enabled** | ON | Cho phép AI tìm kiếm internet |
| **system_prompt** | Tùy chỉnh | Prompt hệ thống cho AI |

## Flow bảo mật

1. **Xác thực role**: Mỗi request kiểm tra role của user
2. **Pending confirmation**: Việc viết dữ liệu y khoa cần xác nhận
3. **Audit log**: Tất cả hành động của AI đều ghi log
4. **Data anonymization**: Dữ liệu bệnh nhân ẩn danh khi AI xử lý
5. **MCP tool validation**: Các công cụ MCP validate input và quyền

## API endpoints cho AI

| Endpoint | Method | Mô tả |
|----------|---------|--------|
| `/api/ai/chat` | POST | Chat với AI |
| `/api/ai/confirm` | POST | Xác nhận pending action |
| `/api/ai/knowledge` | GET/POST | Quản lý tri thức |
| `/api/ai/knowledge/:id` | PUT/DELETE | Sửa/xóa tri thức |

## Giao diện người dùng

1. **Tab Chat**: AI trò chuyện với nhân viên
2. **Tab Tri thức**: Quản lý tri thức y khoa
3. **Modal Edit**: Sửa tri thức (có nút sao chép)
4. **Modal Delete**: Xác nhận xóa
5. **File upload**: Upload tài liệu y khoa

## Giới hạn AI

1. **Không xem**: Dữ liệu tài chính nhạy cảm
2. **Không sửa**: Thông tin cá nhân bệnh nhân (tên, SĐT, CCCD)
3. **Không xóa**: Hồ sơ bệnh nhân hiện có
4. **Chỉ đề xuất**: Đơn thuốc cần xác nhận của bác sĩ
5. **Ẩn danh**: Khi AI tìm kiếm bệnh nhân

---
*Cập nhật lần cuối: 2026-12-25*
*Phiên bản: 1.0 - AI Permission Matrix*