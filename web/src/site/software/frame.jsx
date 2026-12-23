// Khung chung của trang web phần mềm: đầu trang, chân trang có thông tin đơn vị (API công khai /company).
import { Page, SiteHeader, SiteFooter, useTitle } from '../common/Layout.jsx';
import { useJSON } from '../common/api.js';
import { softwarePath, guidePath, GETAPP_PATH, clinicPath, STAFF_PATH, APP_PATH } from '../common/route.js';
import './software.css';

export const BRAND = 'Bonedoc';
export const SAMPLE_CLINIC = clinicPath('PK001');
const NAV = [
  { key: '', href: softwarePath(), label: 'Giới thiệu' },
  { key: 'tinh-nang', href: softwarePath('tinh-nang'), label: 'Tính năng' },
  { key: 'giai-phap', href: softwarePath('giai-phap'), label: 'Giải pháp' },
  { key: 'bang-gia', href: softwarePath('bang-gia'), label: 'Bảng giá' },
  { key: 'bai-viet', href: softwarePath('bai-viet'), label: 'Bài viết' },
  { key: 'huong-dan', href: guidePath(), label: 'Hướng dẫn' },
];
// Dải trên đầu trang: phòng khám vào phần mềm (/quan-ly), người bệnh vào app (/app)
export const LOGIN = { label: 'Đăng nhập:', links: [{ key: 'phong-kham', href: STAFF_PATH, label: 'Phòng khám' }, { key: 'benh-nhan', href: APP_PATH, label: 'Bệnh nhân' }] };

function Company() {
  const { data: c } = useJSON('/api/platform/public/company');
  if (!c) return <p className="sw-foot-co">Bonedoc</p>;
  return (
    <div className="sw-foot-co" aria-label="Thông tin đơn vị">
      <p><b>{c.name}</b></p>
      <dl>
        <div><dt>Mã số thuế</dt><dd>{c.tax_code}</dd></div>
        <div><dt>Địa chỉ</dt><dd>{c.address}</dd></div>
        <div><dt>Điện thoại</dt><dd>{c.phone}</dd></div>
        <div><dt>Email</dt><dd>{c.email}</dd></div>
        <div><dt>Thông báo website với Bộ Công Thương</dt><dd>{c.ecommerce_notice}</dd></div>
      </dl>
    </div>
  );
}

// current: khóa trang đang mở ('' = giới thiệu). Trang không nằm trên menu (điều khoản, dùng thử) truyền khóa riêng.
export function Frame({ current, title, children }) {
  useTitle(title);
  return (
    <Page
      header={<SiteHeader brand={BRAND} href={softwarePath()} nav={NAV} current={current} cta={{ href: softwarePath('dung-thu'), label: 'Dùng thử' }} top={LOGIN} />}
      footer={(
        <SiteFooter links={[
          { href: softwarePath('hoi-dap'), label: 'Hỏi đáp' }, { href: guidePath(), label: 'Hướng dẫn sử dụng' },
          { href: softwarePath('dieu-khoan'), label: 'Điều khoản sử dụng' }, { href: softwarePath('bao-mat'), label: 'Chính sách dữ liệu cá nhân' },
          { href: GETAPP_PATH, label: 'Tải app người bệnh' }, { href: SAMPLE_CLINIC, label: 'Xem trang phòng khám mẫu' },
        ]}><Company /></SiteFooter>
      )}
    >
      {children}
    </Page>
  );
}

export const money = (n) => (Number(n) || 0).toLocaleString('vi-VN') + ' ₫';
