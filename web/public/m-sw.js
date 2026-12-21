/* Service worker của app nhân viên (phạm vi /m/). QUY TẮC:
   - KHÔNG BAO GIỜ lưu đệm /api/* (dữ liệu sức khỏe, phiên đăng nhập): không gọi respondWith cho /api, trình duyệt tự gọi mạng.
   - Điều hướng (mở trang /m/): mạng trước; mất mạng thì trả trang m-offline.html (không có dữ liệu bệnh nhân).
   - Tệp /assets/<tên>-<băm>.<đuôi> là bất biến: lưu đệm, lấy từ đệm trước.
   - Mọi yêu cầu khác (POST, khác nguồn, tệp không bất biến): để trình duyệt xử lý bình thường.
   - Thông báo đẩy: nội dung TRUNG TÍNH do máy chủ gửi ({ title, body, url, tag }); bấm vào tin mở /m/ (phải đăng nhập mới thấy chi tiết). */
const VERSION = 'bonedoc-m-v1';
const SHELL = ['/m-offline.html', '/m-icon-192.png'];
const IMMUTABLE = /^\/assets\/.+-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/i;
const ICON = '/m-icon-192.png';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()).catch(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).catch(() => caches.match('/m-offline.html').then((r) => r || new Response('Không có kết nối mạng', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }))));
    return;
  }
  if (IMMUTABLE.test(url.pathname)) {
    event.respondWith(caches.open(VERSION).then((cache) => cache.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) cache.put(req, res.clone()).catch(() => {});
      return res;
    }))));
  }
});

// Đường dẫn mở khi bấm tin: chỉ trong /m/ của cùng nguồn (không tin đường dẫn từ nơi khác).
function safeUrl(u) {
  try {
    const x = new URL(String(u || '/m/'), self.location.origin);
    return x.origin === self.location.origin && x.pathname.startsWith('/m/') ? x.pathname + x.search + x.hash : '/m/';
  } catch { return '/m/'; }
}

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = {}; }
  const title = String(d.title || 'Thông báo mới').slice(0, 60);
  event.waitUntil(self.registration.showNotification(title, {
    body: String(d.body || 'Có việc cần xem').slice(0, 140), tag: d.tag ? String(d.tag).slice(0, 40) : undefined, renotify: !!d.tag,
    icon: ICON, badge: ICON, data: { url: safeUrl(d.url) },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = safeUrl(event.notification.data && event.notification.data.url);
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (list) => {
    const c = list.find((x) => new URL(x.url).pathname.startsWith('/m/'));
    if (c) {
      try { if ('navigate' in c) await c.navigate(url); } catch { /* khác tài liệu: chỉ đưa lên trước */ }
      return c.focus();
    }
    return self.clients.openWindow(url);
  }));
});
