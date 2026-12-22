// Mã dùng chung của nhóm CRM: nhãn, hằng số, ghi chú pháp lý, hộp nhập hàng loạt.
import { Tag } from '../../ui/index.js';

export const TIER = { none: '—', standard: 'Thường', silver: 'Bạc', gold: 'Vàng', diamond: 'Kim cương' };
export const TYPE = {
  call: 'Cuộc gọi', sms: 'SMS', zalo: 'Zalo', email: 'Email', meeting: 'Gặp trực tiếp', visit_note: 'Ghi chú lượt khám', note: 'Ghi chú',
  message: 'Tin nhắn hệ thống', survey: 'Khảo sát', complaint: 'Khiếu nại', visit: 'Lượt khám', points: 'Điểm', task: 'Nhiệm vụ',
};
// Nguồn ghi nhận đồng ý tiếp thị (khớp SOURCES của máy chủ).
export const CONSENT_SOURCE = { phieu_giay: 'Phiếu giấy', truc_tiep: 'Trực tiếp tại quầy', app: 'Ứng dụng', website: 'Trang web', khac: 'Khác' };
export const CSAT = { doctor: 'bác sĩ', reception: 'lễ tân', wait: 'thời gian chờ', facility: 'cơ sở vật chất' };

// Vai trò xem API nhóm chiến dịch/phản hồi (manager, receptionist); thu ngân chỉ có phần khách hàng.
export const campaignRoles = (hasRole) => hasRole('manager') || hasRole('receptionist');

export const ConsentTag = ({ on }) => (on ? <Tag tone="ok">Đồng ý</Tag> : <Tag>Không</Tag>);

// Ghi chú pháp lý bắt buộc (Nghị định 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân; quy định chống tin nhắn rác)
export function LegalNote({ children }) {
  return (
    <p className="muted">
      {children}
      {' '}Dữ liệu khách hàng là dữ liệu cá nhân (Nghị định 13/2023/NĐ-CP): chỉ dùng đúng mục đích đã được khách đồng ý;
      tin tiếp thị chỉ gửi khi khách đã đồng ý (chống tin nhắn rác).
    </p>
  );
}
