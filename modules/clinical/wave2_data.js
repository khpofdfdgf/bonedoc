// Dữ liệu tĩnh cho đợt 2 của module clinical: sơ đồ răng FDI (KB-07), hình giải phẫu (KB-07), mẫu báo cáo CĐHA (KB-22).
// Mẫu báo cáo CĐHA là văn bản gợi ý "bình thường"; bác sĩ chuyên khoa phải sửa theo hình ảnh thực tế trước khi duyệt.

// FDI: răng vĩnh viễn 11-48 (vùng 1-4, số 1-8); răng sữa 51-85 (vùng 5-8, số 1-5).
const SURFACES = { M: 'Gần', D: 'Xa', O: 'Nhai', I: 'Cắn', B: 'Má/môi', L: 'Lưỡi/khẩu cái', W: 'Cả răng' };
// whole: tình trạng áp cho cả răng (mặt W); color: biến CSS màu (kèm màu dự phòng khi in).
const CONDITIONS = [
  { key: 'healthy', label: 'Bình thường (xóa tình trạng)', whole: false, color: null, code: '' },
  { key: 'caries', label: 'Sâu răng', whole: false, color: 'var(--bad,#b3261e)', code: 'S' },
  { key: 'filled', label: 'Đã trám', whole: false, color: 'var(--info,#1f5fa8)', code: 'T' },
  { key: 'sealant', label: 'Trám bít hố rãnh', whole: false, color: 'var(--ok,#1e7e4a)', code: 'B' },
  { key: 'fracture', label: 'Nứt/gãy', whole: false, color: 'var(--warn-text,#7a5600)', code: 'G' },
  { key: 'crown', label: 'Bọc răng sứ', whole: true, color: 'var(--info,#1f5fa8)', code: 'BS' },
  { key: 'bridge', label: 'Cầu răng', whole: true, color: 'var(--info,#1f5fa8)', code: 'CR' },
  { key: 'root_canal', label: 'Điều trị tủy', whole: true, color: 'var(--warn-text,#7a5600)', code: 'DT' },
  { key: 'implant', label: 'Cấy ghép implant', whole: true, color: 'var(--ok,#1e7e4a)', code: 'IM' },
  { key: 'missing', label: 'Mất răng', whole: true, color: 'var(--muted,#5f6b73)', code: 'M' },
  { key: 'extracted', label: 'Đã nhổ', whole: true, color: 'var(--muted,#5f6b73)', code: 'N' },
];
const ARCHES = {
  permanent: { upper: [[18, 11], [21, 28]], lower: [[48, 41], [31, 38]] },
  primary: { upper: [[55, 51], [61, 65]], lower: [[85, 81], [71, 75]] },
};

// Hình giải phẫu có sẵn (khung 100 x 140). Nét vẽ lưu theo tọa độ này; không phụ thuộc kích thước hiển thị.
const S = 'fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round"';
const BASES = [
  { key: 'body_front', label: 'Cơ thể (mặt trước)', svg: `<g ${S}><circle cx="50" cy="12" r="8"/><path d="M46 20v5M54 20v5"/><path d="M34 27c6-3 26-3 32 0l4 28-6 2-3-18v36H39V39l-3 18-6-2z"/><path d="M39 75l-2 56h9l4-42 4 42h9l-2-56"/><path d="M30 55l-4 14M70 55l4 14"/></g>` },
  { key: 'body_back', label: 'Cơ thể (mặt sau)', svg: `<g ${S}><circle cx="50" cy="12" r="8"/><path d="M46 20v5M54 20v5"/><path d="M34 27c6-3 26-3 32 0l4 28-6 2-3-18v36H39V39l-3 18-6-2z"/><path d="M50 27v48"/><path d="M39 75l-2 56h9l4-42 4 42h9l-2-56"/><path d="M30 55l-4 14M70 55l4 14"/></g>` },
  { key: 'head_face', label: 'Đầu mặt', svg: `<g ${S}><path d="M50 8c-18 0-28 14-28 34 0 22 12 40 28 46 16-6 28-24 28-46 0-20-10-34-28-34z"/><path d="M36 38c3-3 8-3 11 0M53 38c3-3 8-3 11 0"/><path d="M50 44v14l-4 2h8"/><path d="M40 72c6 4 14 4 20 0"/><path d="M22 44c-6 0-6 14 0 14M78 44c6 0 6 14 0 14"/></g>` },
  { key: 'hand', label: 'Bàn tay', svg: `<g ${S}><path d="M34 130V80L22 60c-3-5 3-9 7-5l7 8V30c0-5 8-5 8 0v30V22c0-5 8-5 8 0v38V26c0-5 8-5 8 0v38V36c0-5 8-5 8 0v52c0 14-6 24-10 42z"/></g>` },
  { key: 'foot', label: 'Bàn chân', svg: `<g ${S}><path d="M40 10c-8 0-12 10-12 24 0 22 6 38 4 60-1 14 0 30 18 32 14 1 22-8 20-20-1-8-6-12-6-24 0-14 6-26 0-48-3-14-12-24-24-24z"/><path d="M62 112c4 0 6 3 6 6M56 120c4 0 6 3 6 6"/></g>` },
];
const STROKE_COLORS = { red: 'var(--bad,#b3261e)', blue: 'var(--info,#1f5fa8)', green: 'var(--ok,#1e7e4a)', black: 'var(--text,#1c2429)' };

// Mẫu báo cáo CĐHA theo loại. Mô tả/kết luận "bình thường" làm điểm xuất phát.
const IMAGING_TEMPLATES = [
  { key: 'xr_chest', modality: 'CR', name: 'X-quang ngực thẳng', description: 'Hai phế trường sáng đều, không thấy đám mờ khu trú. Rốn phổi không đậm. Bóng tim không to (chỉ số tim-ngực < 0,5). Hai góc sườn hoành nhọn. Khung xương lồng ngực không thấy tổn thương.', conclusion: 'Chưa thấy bất thường trên phim X-quang ngực thẳng.' },
  { key: 'xr_spine_l', modality: 'CR', name: 'X-quang cột sống thắt lưng', description: 'Đường cong sinh lý cột sống thắt lưng được giữ. Chiều cao thân đốt sống và khe đĩa đệm bình thường. Không thấy gai xương, không thấy hình ảnh trượt đốt sống.', conclusion: 'Chưa thấy bất thường trên phim cột sống thắt lưng.' },
  { key: 'xr_knee', modality: 'CR', name: 'X-quang khớp gối', description: 'Khe khớp đều, không hẹp. Bờ xương không có gai. Cấu trúc xương không thấy đường gãy.', conclusion: 'Chưa thấy bất thường trên phim khớp gối.' },
  { key: 'us_abdomen', modality: 'US', name: 'Siêu âm ổ bụng tổng quát', description: 'Gan kích thước bình thường, echo đồng nhất, không thấy khối khu trú. Túi mật thành mỏng, không sỏi. Đường mật trong và ngoài gan không giãn. Lách, tụy, hai thận kích thước và echo bình thường, không ứ nước. Không có dịch tự do ổ bụng.', conclusion: 'Siêu âm ổ bụng chưa thấy bất thường.' },
  { key: 'us_thyroid', modality: 'US', name: 'Siêu âm tuyến giáp', description: 'Hai thùy và eo tuyến giáp kích thước bình thường, echo đồng nhất, không thấy nhân. Không thấy hạch cổ bất thường.', conclusion: 'Tuyến giáp chưa thấy bất thường trên siêu âm.' },
  { key: 'us_ob', modality: 'US', name: 'Siêu âm sản khoa', description: 'Một thai trong tử cung. Tim thai ... lần/phút. Các số đo sinh trắc: BPD ... mm, HC ... mm, AC ... mm, FL ... mm. Nhau bám ... Nước ối bình thường.', conclusion: 'Thai ... tuần, một thai sống trong tử cung (điền theo kết quả đo).' },
  { key: 'ct_head', modality: 'CT', name: 'CT sọ não không thuốc cản quang', description: 'Nhu mô não không thấy vùng tăng hoặc giảm tỷ trọng khu trú. Hệ thống não thất cân đối, không giãn. Không thấy lệch đường giữa. Xương sọ không thấy đường gãy.', conclusion: 'Chưa thấy tổn thương trên CT sọ não không thuốc.' },
  { key: 'mri_brain', modality: 'MR', name: 'MRI sọ não', description: 'Nhu mô não tín hiệu bình thường trên các chuỗi xung T1, T2, FLAIR. Hệ thống não thất không giãn. Không thấy khối choán chỗ. Không thấy hạn chế khuếch tán.', conclusion: 'Chưa thấy bất thường trên MRI sọ não.' },
];

module.exports = { SURFACES, CONDITIONS, ARCHES, BASES, STROKE_COLORS, IMAGING_TEMPLATES };
