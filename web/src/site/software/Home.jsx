// Giới thiệu phần mềm. Chỉ nói những gì phần mềm đang có; không số liệu khách hàng, không hứa kết quả.
import { Section } from '../common/Layout.jsx';
import { softwarePath, GETAPP_PATH, APP_PATH } from '../common/route.js';
import { Frame, SAMPLE_CLINIC } from './frame.jsx';
import { Icon, Hero, Shot, SHOTS } from './art.jsx';

const FEATURES = [
  ['Tiếp đón và đặt lịch', 'Đăng ký người bệnh, hàng chờ, đặt lịch khám trực tuyến, nhắc lịch hẹn.', 'tiep-don'],
  ['Khám bệnh và kê đơn', 'Hồ sơ khám, chẩn đoán, đơn thuốc, in phiếu cho từng cơ sở.', 'kham-benh'],
  ['Xét nghiệm (LIS)', 'Chỉ định, nhận mẫu, nhập và duyệt kết quả, trả kết quả cho người bệnh.', 'xet-nghiem-cdha'],
  ['Chẩn đoán hình ảnh', 'Chỉ định chụp, quản lý ca, gửi đối tác đọc phim và nhận kết quả đọc.', 'chan-doan-hinh-anh'],
  ['Nhà thuốc và giao thuốc', 'Kho thuốc, bán thuốc theo đơn, giao thuốc tận nơi.', 'nha-thuoc'],
  ['Thu ngân, BHYT, hóa đơn điện tử', 'Thu phí, công nợ, hồ sơ BHYT, lập hóa đơn điện tử.', 'tai-chinh'],
  ['Chăm sóc khách hàng (CRM)', 'Lịch sử liên hệ, nhắc tái khám, chiến dịch gửi tin cho nhóm người bệnh.', 'cham-soc-khach-hang'],
  ['Nhân sự', 'Chấm công, ca làm, bảng lương.', 'nhan-su-luong'],
  ['Báo cáo', 'Doanh thu, lượt khám, thuốc, theo từng cơ sở hoặc toàn hệ thống.', 'bao-cao'],
];
const APPS = [
  ['App cho người bệnh', 'Đặt khám, xem kết quả và đơn thuốc, nhắc tái khám. Cài từ trình duyệt, không cần cửa hàng ứng dụng.', 'app-nguoi-benh'],
  ['App cho nhân viên trên điện thoại', 'Bác sĩ, lễ tân, giao hàng và các vai trò khác dùng đúng phần việc của mình.', 'app-nhan-vien'],
  ['App cho đối tác', 'Phòng đọc phim, nhà thuốc đối tác, đơn vị vận chuyển nhận việc và trả kết quả.', 'doi-tac'],
];
const SAFE = [
  'Nhiều khu vực, nhiều chi nhánh trong một hệ thống; mỗi phòng khám là một vùng dữ liệu riêng.',
  'Dữ liệu nhạy cảm được mã hóa; đăng nhập hai lớp (2FA) cho chủ phòng khám và quản trị.',
  'Phân quyền theo vai trò; mọi thay đổi quan trọng được ghi nhật ký.',
  'Phòng khám tự xuất được dữ liệu của mình bất kỳ lúc nào.',
];

export default function Home() {
  return (
    <Frame current="" title="Bonedoc - Phần mềm quản lý phòng khám nhiều cơ sở">
      <section className="sw-hero">
        <div className="sx-wrap sw-hero-in">
          <div className="sw-hero-text">
            <span className="sw-tag">Dành cho phòng khám và chuỗi phòng khám</span>
            <h1>Phần mềm quản lý phòng khám nhiều cơ sở</h1>
            <p className="sx-lead">Từ lúc người bệnh đặt lịch đến khi thu tiền, giao thuốc và nhắc tái khám, cả phòng khám làm việc trên một hệ thống.</p>
            <div className="sw-cta">
              <a className="sx-btn sx-btn-pri" href={softwarePath('dung-thu')}>Đăng ký dùng thử 30 ngày</a>
              <a className="sx-btn" href={softwarePath('bang-gia')}>Xem bảng giá</a>
            </div>
          </div>
          <Hero />
        </div>
      </section>

      <Section id="xem-phan-mem" title="Xem phần mềm làm việc" lead="Ảnh chụp từ bản dùng thử, dữ liệu mẫu (không có người bệnh thật).">
        <div className="sw-gallery">
          {SHOTS.map((s) => <figure key={s.id} className="sw-fig" data-shot={s.id}><Shot id={s.id} /><figcaption>{s.title}</figcaption></figure>)}
        </div>
      </Section>

      <Section id="tinh-nang" title="Phần mềm có những gì" lead="Các phần việc chính của một phòng khám, dùng chung dữ liệu.">
        <div className="sx-grid">
          {FEATURES.map(([t, d, ic]) => <article key={t} className="sx-card sw-feat"><Icon name={ic} /><h3>{t}</h3><p>{d}</p></article>)}
        </div>
      </Section>

      <Section id="app" title="App cho từng nhóm người dùng" tone="soft">
        <div className="sx-grid">
          {APPS.map(([t, d, ic]) => <article key={t} className="sx-card sw-feat"><Icon name={ic} /><h3>{t}</h3><p>{d}</p></article>)}
        </div>
        <p className="sx-row" style={{ marginTop: 20 }}>
          <a className="sx-btn sx-btn-pri" href={APP_PATH} data-a="patient-login">Bệnh nhân đăng nhập</a>
          <a className="sx-btn" href={GETAPP_PATH}>Cài app người bệnh</a>
          <a className="sx-btn" href={SAMPLE_CLINIC}>Xem trang phòng khám mẫu</a>
        </p>
        <p className="sx-muted sx-small">Mỗi phòng khám có trang web riêng giới thiệu dịch vụ, bác sĩ và giờ làm việc. Trang mẫu dùng dữ liệu thử.</p>
      </Section>

      <Section id="an-toan" title="Dữ liệu và an toàn">
        <ul className="sw-list">{SAFE.map((s) => <li key={s}>{s}</li>)}</ul>
        <p className="sx-small sx-muted" style={{ marginTop: 12 }}>Xem <a href={softwarePath('bao-mat')}>chính sách xử lý dữ liệu cá nhân</a> (bản nháp, chờ luật sư duyệt).</p>
      </Section>

      <Section id="bat-dau" title="Bắt đầu như thế nào" tone="soft">
        <ol className="sw-steps">
          <li><b>Đăng ký dùng thử.</b> Điền biểu mẫu ngắn, không cần thẻ thanh toán.</li>
          <li><b>Chúng tôi liên hệ.</b> Hỏi nhu cầu của phòng khám và tạo phòng khám dùng thử cho bạn.</li>
          <li><b>Dùng thử 30 ngày.</b> Tự thử các chức năng, hỏi chúng tôi khi cần. Hết hạn thì chọn gói phù hợp hoặc dừng.</li>
        </ol>
        <p style={{ marginTop: 20 }}><a className="sx-btn sx-btn-pri" href={softwarePath('dung-thu')}>Đăng ký dùng thử</a></p>
      </Section>
    </Frame>
  );
}
