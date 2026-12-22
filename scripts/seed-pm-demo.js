#!/usr/bin/env node
// Dữ liệu MẪU cho trang phần mềm: 3 bài viết ở /phan-mem/bai-viet (Đợt 9, nhóm PM). KHÔNG dùng khi chạy thật.
//   node scripts/seed-pm-demo.js        (dừng máy chủ trước khi chạy; chỉ thêm khi chưa có bài nào, chạy lại không tạo trùng)
// Dùng core/platform.js như scripts/seed-platform-demo.js (mở data/platform.db). Bài đã xuất bản. Nội dung không trích điều luật.
// Trước khi chạy thật: vào /platform > Bài viết, gỡ rồi xóa 3 bài mẫu (hoặc xóa trong CSDL).
const path = require('node:path');
if (process.env.NODE_ENV === 'production') { console.error('Không tạo dữ liệu mẫu khi NODE_ENV=production'); process.exit(1); }
const { slugOf } = require('../platform/modules/blog');
const { createPlatform } = require('../core/platform');

const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const NOTE = '> **Bài mẫu để thử, xóa trước khi chạy thật.**';

const POSTS = [
  { title: 'Chuẩn bị dữ liệu trước khi chuyển sang phần mềm quản lý phòng khám',
    description: 'Việc cần làm trước khi chuyển dữ liệu từ sổ sách hoặc phần mềm cũ sang phần mềm mới. Bài mẫu để thử, xóa trước khi chạy thật.',
    body: `${NOTE}

Chuyển sang phần mềm mới thường mất thời gian ở khâu dữ liệu hơn là khâu cài đặt. Bài này liệt kê những việc nên làm trước.

## Danh sách việc cần chuẩn bị

1. **Hồ sơ bệnh nhân:** gom về một bảng, mỗi người một dòng. Kiểm tra họ tên, ngày sinh, số điện thoại.
2. **Danh mục dịch vụ và giá:** tên dịch vụ, nhóm dịch vụ, giá hiện hành.
3. **Danh mục thuốc và vật tư:** tên, đơn vị tính, giá, số lô và hạn dùng nếu đang quản lý theo lô.
4. **Nhân viên:** họ tên, vai trò, số chứng chỉ hành nghề (nếu có).

## Lưu ý

- Nên thử với một nhóm nhỏ hồ sơ trước, rồi mới nhập hàng loạt.
- Phần mềm có chức năng nhập hồ sơ hàng loạt, xem thêm ở [tính năng tiếp đón và lịch hẹn](/phan-mem/tinh-nang/tiep-don).
- Giữ lại dữ liệu cũ cho đến khi đối chiếu xong.

Muốn thử với dữ liệu của phòng khám bạn, hãy [đăng ký dùng thử](/phan-mem/dung-thu).
` },
  { title: 'Đặt lịch hẹn và nhắc lịch: những điều cần cấu hình',
    description: 'Các thiết lập nên kiểm tra khi bật đặt lịch trực tuyến và nhắc lịch cho người bệnh. Bài mẫu để thử, xóa trước khi chạy thật.',
    body: `${NOTE}

Đặt lịch và nhắc lịch giúp giảm lượt người bệnh bỏ hẹn. Bài này nói về những thiết lập cần xem lại trước khi bật.

## Đặt lịch

- Lịch làm việc của bác sĩ theo ca và theo phòng.
- Số lịch tối đa mỗi người bệnh được giữ cùng lúc.
- Nội dung đồng ý xử lý thông tin khi người bệnh đặt lịch.

## Nhắc lịch

Phần mềm nhắc lịch trước 24 giờ và 2 giờ, có khung giờ yên tĩnh. Gửi tin thật qua SMS hoặc Zalo cần đăng ký với nhà cung cấp; khi chưa đăng ký, phần mềm chạy ở chế độ mô phỏng. Xem [nhóm tính năng tin nhắn SMS, email và thông báo](/phan-mem/tinh-nang/tin-nhan-sms-email).

## Thử trước

Hãy thử với vài lịch hẹn giả, kiểm tra người bệnh nhận được gì, rồi mới mở cho mọi người. Xem thêm [hỏi đáp](/phan-mem/hoi-dap).
` },
  { title: 'Tin nhắn SMS cho phòng khám: cần đăng ký những gì',
    description: 'Tổng quan những bước cần làm để gửi SMS thật từ phần mềm: nhà cung cấp, tên thương hiệu, mẫu tin. Bài mẫu để thử, xóa trước khi chạy thật.',
    body: `${NOTE}

Phần mềm có sẵn các tin như mã đăng nhập, nhắc lịch và mã nhận hàng. Để gửi ra điện thoại thật, phòng khám cần làm vài việc với nhà cung cấp SMS.

## Các bước thường gặp

1. Chọn nhà cung cấp SMS và mở tài khoản.
2. Đăng ký tên thương hiệu (brandname) hiển thị ở người nhận.
3. Đăng ký mẫu nội dung tin với nhà cung cấp.
4. Nhập thông tin tài khoản vào hệ thống và gửi thử.

## Trong lúc chờ đăng ký

Hệ thống chạy ở chế độ mô phỏng: tin được ghi nhận nhưng không gửi ra ngoài. Cách này đủ để kiểm tra luồng làm việc.

## Tin quảng cáo

Tin quảng cáo có quy định riêng. Phòng khám nên xác nhận nội dung với luật sư trước khi gửi và tôn trọng người đã từ chối nhận tin.

Xem thêm [nhóm tính năng tin nhắn](/phan-mem/tinh-nang/tin-nhan-sms-email) và [bảng giá](/phan-mem/bang-gia).
` },
];

const p = createPlatform({ dataDir, log: (...a) => console.log(...a) });
try {
  if (p.pdb.get('SELECT COUNT(*) n FROM blog_posts').n > 0) console.log('Đã có bài viết, không thêm bài mẫu.');
  else {
    const now = Date.now();
    POSTS.forEach((o, k) => {
      const at = new Date(now - (POSTS.length - k) * 86400e3).toISOString();
      const slug = slugOf(o.title);
      p.pdb.run(`INSERT INTO blog_posts(slug, title, description, body, status, published_at, modified_at, created_by, updated_by, created_at, updated_at) VALUES (?,?,?,?, 'published', ?,?, 'seed', 'seed', ?,?)`,
        slug, o.title, o.description, o.body, at, at, at, at);
      console.log('Thêm bài mẫu:', '/phan-mem/bai-viet/' + slug);
    });
  }
} finally { p.close(); }
