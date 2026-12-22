// Nội dung máy chủ dựng sẵn trong #root (core/site-html.js meta.body), lấy TRƯỚC khi React vẽ đè.
// Dùng làm màn chờ của cả trang (PageLoading trong Layout.jsx): người xem thấy ngay nội dung thay vì "Đang tải…".
// An toàn: đây chính là HTML máy chủ đã trả cho trình duyệt (đã thoát / qua core/md.js), không phải dữ liệu người dùng nhập ở trình duyệt.
const el = typeof document !== 'undefined' ? document.getElementById('root') : null;
export const SSR_HTML = el ? el.innerHTML.replace(/<!--SITE_BODY-->/g, '').trim() : '';
