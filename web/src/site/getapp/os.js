// Nhận hệ điều hành và nội dung hướng dẫn cài app (hàm thuần, có test ở tests/site-app.test.js).
export const OS_LIST = [
  { key: 'android', label: 'Android' },
  { key: 'ios', label: 'iPhone / iPad' },
  { key: 'desktop', label: 'Máy tính' },
];

// iPadOS 13+ tự nhận là Macintosh, phân biệt bằng màn hình cảm ứng.
export function detectOs(ua = '', touchPoints = 0) {
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Macintosh/i.test(ua) && touchPoints > 1) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

export const STEPS = {
  android: {
    steps: [
      'Mở trang này bằng Chrome (không dùng trình duyệt trong Zalo hay Facebook).',
      'Bấm "Mở app để cài hoặc dùng ngay", hoặc quét mã QR ở trên.',
      'Bấm nút ba chấm ở góc trên bên phải của Chrome.',
      'Chọn "Cài đặt ứng dụng" hoặc "Thêm vào Màn hình chính", rồi bấm "Cài đặt".',
      'Mở app Bonedoc từ màn hình chính và đăng nhập bằng số điện thoại.',
    ],
    note: 'Cho phép thông báo khi app hỏi để nhận nhắc lịch hẹn và tin kết quả.',
  },
  ios: {
    steps: [
      'Mở trang này bằng Safari (các trình duyệt khác trên iPhone không cài được app).',
      'Bấm "Mở app để cài hoặc dùng ngay", hoặc quét mã QR ở trên.',
      'Bấm nút Chia sẻ (hình ô vuông có mũi tên lên) ở thanh dưới của Safari.',
      'Kéo xuống, chọn "Thêm vào MH chính", rồi bấm "Thêm".',
      'Mở app Bonedoc từ màn hình chính và đăng nhập bằng số điện thoại.',
    ],
    note: 'Nhận thông báo trên iPhone cần iOS 16.4 trở lên và phải mở app từ biểu tượng ở màn hình chính, không phải từ Safari.',
  },
  desktop: {
    steps: [
      'Mở trang này bằng Chrome hoặc Edge.',
      'Bấm "Mở app để cài hoặc dùng ngay" để vào app.',
      'Trên thanh địa chỉ, bấm biểu tượng "Cài đặt" (hình máy tính có mũi tên xuống), hoặc vào menu và chọn "Cài đặt Bonedoc".',
      'Bấm "Cài đặt". App mở trong cửa sổ riêng và có biểu tượng trên máy tính.',
      'Không muốn cài thì dùng ngay trên trình duyệt, không mất gì.',
    ],
    note: 'Firefox và Safari trên máy tính không cài app được, nhưng vẫn dùng bình thường trên trang web.',
  },
};
