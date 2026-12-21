// Phần dùng chung của trang Đối tác (ph_partners): nhãn loại, trạng thái hợp đồng.
export const TYPES = { insurance: 'Bảo hiểm', lab: 'Xét nghiệm', hospital: 'Bệnh viện chuyển tuyến', other: 'Khác', buyer: 'Đối tác mua thuốc', logistics: 'Vận chuyển', imaging: 'Chẩn đoán hình ảnh (CT, MRI)' };
export const CONTRACT_ST = { active: ['ok', 'Hiệu lực'], expired: ['bad', 'Hết hạn'], terminated: ['bad', 'Đã chấm dứt'], upcoming: ['warn', 'Chưa hiệu lực'] };
