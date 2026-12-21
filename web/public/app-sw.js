/* Service worker của app bệnh nhân (phạm vi /app). QUY TẮC:
   - KHÔNG BAO GIỜ lưu đệm /api/* (dữ liệu sức khỏe, phiên đăng nhập): không gọi respondWith cho /api, trình duyệt tự gọi mạng.
   - Điều hướng (mở trang /app): mạng trước; mất mạng thì trả trang app-offline.html.
   - Tệp /assets/<tên>-<băm>.<đuôi> là bất biến: lưu đệm, lấy từ đệm trước.
   - Mọi yêu cầu khác (POST, khác nguồn, tệp không bất biến): để trình duyệt xử lý bình thường. */
const VERSION = 'bonedoc-app-v1';
const SHELL = ['/app-offline.html', '/app-icon-192.png'];
const IMMUTABLE = /^\/assets\/.+-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/i;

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
    event.respondWith(fetch(req).catch(() => caches.match('/app-offline.html').then((r) => r || new Response('Không có kết nối mạng', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }))));
    return;
  }
  if (IMMUTABLE.test(url.pathname)) {
    event.respondWith(caches.open(VERSION).then((cache) => cache.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) cache.put(req, res.clone()).catch(() => {});
      return res;
    }))));
  }
});
