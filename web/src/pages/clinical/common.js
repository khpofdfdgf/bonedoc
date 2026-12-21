// Hằng số và hàm dùng chung cho nhóm trang chuyên môn C2 (tra cứu bệnh án, răng, CĐHA, xét nghiệm, ngoại tuyến, báo cáo, đơn quốc gia).
export const A = '/api/clinical';

export const ENC_STATUS = { draft: 'Nháp', examining: 'Đang khám', completed: 'Đã hoàn tất', signed: 'Đã ký' };

// Dòng nhãn + ô nhập nằm ngang trong thanh công cụ (như "Từ [ngày]")
export const inlineLabel = { flexDirection: 'row', alignItems: 'center', gap: 4 };
