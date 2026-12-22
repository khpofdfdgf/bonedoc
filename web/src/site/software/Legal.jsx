// Điều khoản sử dụng và chính sách xử lý dữ liệu cá nhân. BẢN NHÁP, chờ luật sư duyệt (docs/legal-keys/wave6_marketing.json).

import { useJSON } from '../common/api.js';
import { softwarePath } from '../common/route.js';
import { H1Section as Section } from './content.jsx';
import { Frame } from './frame.jsx';

function Draft({ version }) {
  return (
    <div className="sx-note sw-draft" role="note">
      Bản nháp, chờ luật sư duyệt. Nội dung có thể thay đổi trước khi chính thức áp dụng.{version ? ` Phiên bản: ${version}.` : ''}
    </div>
  );
}

export function Terms() {
  const { data: c } = useJSON('/api/platform/public/company');
  return (
    <Frame current="dieu-khoan" title="Điều khoản sử dụng - Bonedoc">
      <Section id="dieu-khoan" title="Điều khoản sử dụng">
        <Draft version={c?.consent_version} />
        <div className="sw-doc">
          <p>Trang này áp dụng cho việc dùng trang web Bonedoc và dịch vụ dùng thử phần mềm quản lý phòng khám do {c?.name || 'đơn vị vận hành'} cung cấp.</p>

          <h2>1. Dịch vụ</h2>
          <p>Bonedoc là phần mềm quản lý phòng khám cung cấp theo hình thức thuê bao qua mạng. Dịch vụ dùng thử kéo dài 30 ngày kể từ ngày chúng tôi tạo phòng khám dùng thử cho bạn. Chúng tôi có thể từ chối hoặc ngừng dùng thử nếu thấy thông tin đăng ký không đúng hoặc có dấu hiệu lạm dụng.</p>

          <h2>2. Đăng ký dùng thử</h2>
          <p>Bạn cần cung cấp thông tin đúng và đang có quyền đại diện cho phòng khám. Gửi biểu mẫu chưa tạo hợp đồng. Chúng tôi liên hệ lại và tạo tài khoản cho bạn.</p>

          <h2>3. Dữ liệu trong thời gian dùng thử</h2>
          <p>Nên dùng dữ liệu thử khi dùng thử. Nếu bạn nhập dữ liệu người bệnh thật, bạn là bên chịu trách nhiệm về dữ liệu đó và về việc xin phép người bệnh theo quy định; chúng tôi chỉ xử lý dữ liệu theo yêu cầu của bạn để cung cấp dịch vụ. Khi dùng chính thức, hai bên ký thỏa thuận xử lý dữ liệu riêng.</p>

          <h2>4. Giá và thanh toán</h2>
          <p>Giá trên <a href={softwarePath('bang-gia')}>bảng giá</a> là giá tham khảo. Giá, thuế và điều kiện thanh toán cuối cùng ghi trong hợp đồng và hóa đơn. Dùng thử không thu phí và không tự động chuyển thành gói trả phí.</p>

          <h2>5. Trách nhiệm chuyên môn</h2>
          <p>Phần mềm hỗ trợ quản lý và lưu trữ. Mọi quyết định khám bệnh, chữa bệnh do người hành nghề có chứng chỉ chịu trách nhiệm. Nội dung trên trang web này không phải lời khuyên y khoa.</p>

          <h2>6. Hạn chế trách nhiệm</h2>
          <p>Dịch vụ dùng thử cung cấp trên cơ sở sẵn có. Chúng tôi cố gắng giữ dịch vụ ổn định nhưng không cam kết không gián đoạn trong thời gian dùng thử. Phần này cần luật sư xác định mức giới hạn phù hợp.</p>

          <h2>7. Chấm dứt và xuất dữ liệu</h2>
          <p>Bạn có thể dừng dùng thử bất kỳ lúc nào. Hết thời hạn dùng thử mà không ký hợp đồng, bạn được xuất dữ liệu của mình trong một khoảng thời gian trước khi chúng tôi xóa. Số ngày cụ thể ghi trong hợp đồng hoặc thông báo gửi cho bạn.</p>

          <h2>8. Liên hệ</h2>
          <p>{c?.name || 'Đang cập nhật'}. Email: {c?.email || 'Đang cập nhật'}. Điện thoại: {c?.phone || 'Đang cập nhật'}.</p>
          <p className="sw-meta">Xem thêm <a href={softwarePath('bao-mat')}>Chính sách xử lý dữ liệu cá nhân</a>.</p>
        </div>
      </Section>
    </Frame>
  );
}

export function Privacy() {
  const { data: c } = useJSON('/api/platform/public/company');
  const days = c?.retention_days || 90;
  return (
    <Frame current="bao-mat" title="Chính sách xử lý dữ liệu cá nhân - Bonedoc">
      <Section id="bao-mat" title="Chính sách xử lý dữ liệu cá nhân">
        <Draft version={c?.consent_version} />
        <div className="sw-doc">
          <p>Trang này giải thích cách chúng tôi xử lý thông tin bạn gửi qua biểu mẫu đăng ký dùng thử trên trang web này. Dữ liệu người bệnh nằm trong phần mềm do từng phòng khám quản lý và không thuộc phạm vi trang này.</p>

          <h2>1. Chúng tôi thu thập gì</h2>
          <ul>
            <li>Họ tên, số điện thoại, email của người đăng ký.</li>
            <li>Tên phòng khám, tỉnh/thành, số cơ sở.</li>
            <li>Lời nhắn (nếu bạn nhập).</li>
            <li>Thời điểm bạn đồng ý và phiên bản chính sách bạn đã đồng ý. Địa chỉ IP chỉ được lưu dưới dạng mã băm một chiều để chống gửi lặp.</li>
          </ul>

          <h2>2. Mục đích</h2>
          <p>Chỉ để liên hệ lại, tư vấn và tạo phòng khám dùng thử cho bạn. Chúng tôi không bán thông tin của bạn và không dùng để gửi quảng cáo của bên khác.</p>

          <h2>3. Cơ sở xử lý</h2>
          <p>Sự đồng ý của bạn khi đánh dấu ô đồng ý trên biểu mẫu. Bạn có thể rút lại đồng ý bất kỳ lúc nào bằng cách liên hệ chúng tôi.</p>

          <h2>4. Lưu trữ và bảo vệ</h2>
          <p>Họ tên, số điện thoại, email và lời nhắn được mã hóa khi lưu. Chỉ quản trị viên hệ thống xem được. Dữ liệu đặt trên máy chủ do chúng tôi quản lý.</p>

          <h2>5. Thời hạn lưu</h2>
          <p>Nếu bạn không trở thành khách hàng, chúng tôi tự xóa đăng ký sau {days} ngày kể từ ngày bạn gửi. Nếu bạn trở thành khách hàng, thông tin liên hệ được giữ theo hợp đồng và quy định pháp luật.</p>

          <h2>6. Quyền của bạn</h2>
          <p>Bạn có quyền yêu cầu xem, sửa, xóa thông tin của mình, hạn chế xử lý hoặc rút lại đồng ý. Gửi yêu cầu tới email bên dưới; chúng tôi trả lời trong thời hạn luật định.</p>

          <h2>7. Chia sẻ</h2>
          <p>Chúng tôi không chuyển thông tin này cho bên thứ ba, trừ khi pháp luật yêu cầu.</p>

          <h2>8. Liên hệ</h2>
          <p>{c?.name || 'Đang cập nhật'}. Địa chỉ: {c?.address || 'Đang cập nhật'}. Email: {c?.email || 'Đang cập nhật'}.</p>
          <p className="sw-meta">Xem thêm <a href={softwarePath('dieu-khoan')}>Điều khoản sử dụng</a>.</p>
        </div>
      </Section>
    </Frame>
  );
}
