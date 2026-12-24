// Hình vẽ của trang web phần mềm, tự vẽ bằng SVG (không ảnh có bản quyền, không tải từ ngoài).
//   - Icon: bộ biểu tượng nét 24x24 cho khối tính năng / giải pháp / app (cùng một kiểu nét, màu theo biến --sx-brand).
//   - Shot: ảnh chụp màn hình thật (dữ liệu mẫu) ở /site/img/, có srcset, width/height và chữ thay thế tiếng Việt.
//   - Hero: hình minh họa đầu trang chủ (/site/img/hero.svg).
// Ảnh chụp do scripts/build-site-images.js tạo; danh sách và chữ thay thế nằm ở SHOTS bên dưới (script đọc lại chính tệp này).

const P = {
  'tiep-don': ['M3 8a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3z', 'M3 10h18', 'M8 3v4', 'M16 3v4', 'M8 14h3'],
  'kham-benh': ['M6 3v6a4 4 0 0 0 8 0V3', 'M10 13v2a5 5 0 0 0 10 0v-2', 'M20 11m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0'],
  'xet-nghiem-cdha': ['M9 3h6', 'M10 3v6l-5 9a2 2 0 0 0 1.800 3h10.400a2 2 0 0 0 1.800-3l-5-9V3', 'M8 15h8'],
  'chan-doan-hinh-anh': ['M4 8V5a1 1 0 0 1 1-1h3', 'M16 4h3a1 1 0 0 1 1 1v3', 'M20 16v3a1 1 0 0 1-1 1h-3', 'M8 20H5a1 1 0 0 1-1-1v-3', 'M3 12h18'],
  'nha-thuoc': ['M10.500 20.500a5 5 0 0 1-7-7l10-10a5 5 0 0 1 7 7z', 'M8.500 8.500l7 7'],
  'tai-chinh': ['M6 3h12v18l-3-2-3 2-3-2-3 2z', 'M9 8h6', 'M9 12h6'],
  'nhan-su-luong': ['M9 11a3 3 0 1 0 0-6a3 3 0 0 0 0 6z', 'M3 20a6 6 0 0 1 12 0', 'M17 10a2.500 2.500 0 1 0 0-5', 'M17 14a5 5 0 0 1 4 6'],
  'cham-soc-khach-hang': ['M4 5h16v11H9l-5 4z', 'M12 13.500l-3-3a1.800 1.800 0 0 1 3-2a1.800 1.800 0 0 1 3 2z'],
  'quan-tri': ['M12 3l8 3v6c0 5-3.500 8-8 9c-4.500-1-8-4-8-9V6z', 'M8.500 12l2.500 2.500l4.500-5'],
  'bao-cao': ['M4 20V11', 'M10 20V4', 'M16 20v-6', 'M22 20H2', 'M20 20v-9'],
  'giao-thuoc': ['M2 6h11v10H2z', 'M13 9h4l4 4v3h-8', 'M7 18m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0', 'M17 18m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0'],
  'app-nguoi-benh': ['M8.500 2h7A1.500 1.500 0 0 1 17 3.500v17a1.500 1.500 0 0 1-1.500 1.500h-7A1.500 1.500 0 0 1 7 20.500v-17A1.500 1.500 0 0 1 8.500 2z', 'M11 18.500h2', 'M10 7h4', 'M10 10.500h4'],
  'doi-tac': ['M6 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0', 'M18 6m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0', 'M18 18m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0', 'M8.600 10.500l6.800-3.500', 'M8.600 13.500l6.800 3.500'],
  'app-nhan-vien': ['M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z', 'M9 11m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0', 'M5.500 16a3.500 3.500 0 0 1 7 0', 'M14.500 10h4', 'M14.500 14h4'],
  'trang-web': ['M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0-18 0', 'M3 12h18', 'M12 3c3 3 3 15 0 18c-3-3-3-15 0-18z'],
  'tin-nhan-sms-email': ['M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z', 'M3 7l9 6l9-6'],
  'da-khoa': ['M4 21V6l8-3l8 3v15', 'M2 21h20', 'M12 8v6', 'M9 11h6'],
  'chuyen-khoa': ['M12 3l9 5l-9 5l-9-5z', 'M3 13l9 5l9-5'],
  'nha-khoa': ['M8 3c-2.500 0-4.500 2-4.500 5c0 4 2 5.500 2.500 8c.500 2.500 1.200 5 2.800 5c1.800 0 1.200-4.500 3.200-4.500s1.400 4.500 3.200 4.500c1.600 0 2.300-2.500 2.800-5c.500-2.500 2.500-4 2.500-8c0-3-2-5-4.500-5c-2 0-2.500 1-4 1s-2-1-4-1z'],
  'chuoi-nhieu-chi-nhanh': ['M12 5m-2.500 0a2.500 2.500 0 1 0 5 0a2.500 2.500 0 1 0-5 0', 'M5 19m-2.500 0a2.500 2.500 0 1 0 5 0a2.500 2.500 0 1 0-5 0', 'M19 19m-2.500 0a2.500 2.500 0 1 0 5 0a2.500 2.500 0 1 0-5 0', 'M12 7.500v4', 'M12 11.500H5v5', 'M12 11.500h7v5'],
  'nha-thuoc-giao-thuoc': ['M3 8l9-5l9 5v8l-9 5l-9-5z', 'M3 8l9 5l9-5', 'M12 13v8'],
};

// Icon trong vòng tròn nền nhạt. name: khóa như trên (thiếu thì dùng 'quan-tri'). Trang trí, ẩn với trình đọc màn hình (tên khối đã có chữ).
export function Icon({ name, size = 44 }) {
  const d = P[name] || P['quan-tri'];
  return (
    <span className="sw-ico" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 24 24" width={Math.round(size * 0.54)} height={Math.round(size * 0.54)} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        {d.map((p) => <path key={p} d={p} />)}
      </svg>
    </span>
  );
}

// Hình đầu trang chủ. Không lười tải: là ảnh lớn nhất nên báo trước với trình duyệt (fetchpriority).
export function Hero() {
  return (
    <img className="sw-hero-img" src="/site/img/hero.svg" width="640" height="400" fetchpriority="high" decoding="async"
      alt="Bonedoc trên máy tính và điện thoại: bảng điều khiển phòng khám cho nhân viên và app đặt khám cho người bệnh" />
  );
}

// Ảnh chụp màn hình thật từ dữ liệu mẫu. Tệp: /site/img/<id>-640.webp và <id>-1280.webp (tạo bằng scripts/build-site-images.js).
// Mỗi mục: id, tên hiển thị, chữ thay thế, kích thước ảnh 1280 (rộng x cao). Giữ một dòng một mục: script đọc bằng biểu thức chính quy.
export const SHOTS = [
  { id: 'tiep-don', title: 'Tiếp đón', alt: 'Màn hình tiếp đón của Bonedoc: danh sách lịch hẹn và hàng chờ trong ngày của phòng khám', w: 1280, h: 800 },
  { id: 'kham-benh', title: 'Khám bệnh', alt: 'Màn hình khám bệnh của bác sĩ trên Bonedoc: hàng chờ khám, hồ sơ bệnh án và đơn thuốc', w: 1280, h: 800 },
  { id: 'thu-ngan', title: 'Thu ngân', alt: 'Màn hình thu ngân của Bonedoc: phiếu thu, dịch vụ đã dùng và các hình thức thanh toán', w: 1280, h: 800 },
  { id: 'kho-thuoc', title: 'Kho thuốc', alt: 'Màn hình kho thuốc của Bonedoc: tồn kho, hạn dùng và cảnh báo sắp hết thuốc', w: 1280, h: 800 },
  { id: 'app-benh-nhan', title: 'App bệnh nhân', alt: 'App Bonedoc trên điện thoại của người bệnh: lịch khám sắp tới, kết quả và đơn thuốc', w: 390, h: 800 },
  { id: 'bao-cao', title: 'Báo cáo', alt: 'Màn hình báo cáo của Bonedoc: doanh thu, lượt khám và biểu đồ theo thời gian', w: 1280, h: 800 },
];

// Một ảnh chụp: srcset 640/1280 (ảnh điện thoại chỉ có 1 cỡ), có kích thước để không giật bố cục, tải lười.
export function Shot({ id, sizes = '(min-width: 900px) 360px, 100vw', eager = false }) {
  const s = SHOTS.find((x) => x.id === id);
  if (!s) return null;
  const phone = s.w < 600;
  const h640 = Math.round(640 * s.h / s.w);
  const src = phone ? `/site/img/${s.id}-390.webp` : `/site/img/${s.id}-640.webp`;
  return (
    <img className={'sw-shot' + (phone ? ' sw-shot-phone' : '')} src={src}
      srcSet={phone ? undefined : `/site/img/${s.id}-640.webp 640w, /site/img/${s.id}-1280.webp 1280w`} sizes={phone ? undefined : sizes}
      width={phone ? s.w : 640} height={phone ? s.h : h640} loading={eager ? undefined : 'lazy'} decoding="async" alt={s.alt} />
  );
}
