---
title: Ảnh trên trang giới thiệu phần mềm
description: Ảnh hình minh họa, ảnh chụp màn hình và ảnh chia sẻ của trang giới thiệu nằm ở đâu, và cách dựng lại khi giao diện đổi.
roles: [sysadmin]
menus: []
apps: [platform]
order: 45
---
Trang giới thiệu phần mềm (gốc `/` và `/phan-mem/...`) dùng ảnh do chúng tôi tự dựng. Không dùng ảnh mua hoặc ảnh tải từ mạng, nên không vướng bản quyền.

## Ảnh nằm ở đâu
Tất cả nằm trong thư mục `web/public/site/`. Sau khi dựng giao diện, máy chủ trả chúng ở địa chỉ `/site/...`.
- `img/hero.svg`: hình minh họa đầu trang chủ (máy tính và điện thoại). Vẽ tay bằng SVG, sửa được bằng trình soạn văn bản.
- `img/<màn hình>-640.webp` và `-1280.webp`: ảnh chụp màn hình phần mềm (Tiếp đón, Khám bệnh, Thu ngân, Kho thuốc, Báo cáo). `img/app-benh-nhan-390.webp` là app người bệnh trên điện thoại. Dữ liệu trong ảnh là dữ liệu mẫu, chỉ có tên giả.
- `og/<trang>.png`: ảnh chia sẻ 1200x630 khi gửi đường dẫn qua Zalo, Facebook. Mỗi trang một ảnh; bài viết không có ảnh bìa dùng `og/bai-viet.png`.
- Biểu tượng nhỏ ở các khối tính năng và giải pháp là SVG nằm trong `web/src/site/software/art.jsx`.

## Dựng lại ảnh sau khi giao diện đổi
Cần máy có Chrome hoặc Edge. Từ thư mục gốc của mã nguồn:

```
node scripts/build-site-images.js
```

Lệnh tự dựng một máy chủ tạm với dữ liệu mẫu, chụp lại các màn hình, rồi vẽ lại ảnh chia sẻ. Không đụng tới dữ liệu thật và không cần Internet. Mất khoảng 2 phút (có một lần chờ 40 giây vì app người bệnh giới hạn số lần gửi mã).

Chạy một phần:
- `--only shots`: chỉ ảnh chụp màn hình.
- `--only og`: chỉ ảnh chia sẻ (sau khi đổi chữ ở mục `OG` trong tệp script).
- `--build`: dựng giao diện mới vào thư mục tạm trước khi chụp (mặc định dùng `web/dist`).
- `--list`: in các mục menu của tài khoản mẫu, để chọn màn hình khác.

Muốn đổi màn hình được chụp, sửa danh sách `SCREENS` trong `scripts/build-site-images.js` và danh sách `SHOTS` (chữ thay thế mô tả ảnh) trong `web/src/site/software/art.jsx`. Sau đó chạy lại lệnh trên, dựng giao diện (`npm run build` trong `web`) và kiểm tra bằng mắt.

## Lưu ý
- Tổng dung lượng ảnh của trang chủ trên máy tính giữ dưới 500 KB (bài kiểm tra tự động `tests/site-software.test.js` canh giới hạn này). Mỗi ảnh chia sẻ dưới 300 KB.
- Máy chủ cho trình duyệt lưu ảnh trong `/site/` một ngày. Đổi ảnh thì người xem thấy ảnh mới sau tối đa một ngày; Zalo và Facebook có thể giữ ảnh chia sẻ cũ lâu hơn.
- Trang cần có `PUBLIC_URL` (ví dụ `https://bonedoc.vn`) để thẻ `og:image` là địa chỉ đầy đủ.