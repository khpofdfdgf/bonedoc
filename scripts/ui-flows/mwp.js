// Kịch bản nhóm WP (đợt 4), 390 px: PWA /m/ (manifest, biểu tượng, service worker phạm vi /m/ không lưu đệm /api),
// màn hình Tôi (thông báo đẩy, cài app, việc chờ gửi), hộp thư đi: mất mạng giả lập bằng DevTools -> send() xếp hàng -> dải báo
// -> có mạng lại -> tự gửi; chống trùng key; đúng người; việc bị từ chối vào "không gửi được" rồi Bỏ; thân yêu cầu mã hóa, khóa không trích xuất được.
//   $env:WEB_STAFF_SCREENS='me'; node --no-warnings scripts/ui-check.js --build --entries staff,index --users none --flow scripts/ui-flows/mwp.js --out "$env:KIROCREW_SCRATCH\w4-WP\flow"
// Lưu ý: 4xx của /api/push/subscribe với endpoint lạ là CỐ Ý (kiểm tra việc bị từ chối không xếp hàng, và việc hỏng vào danh sách "không gửi được").
const ST = require('./_lib/staff');

const OFF = { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 };
const ON = { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 };
const net = (B, off) => B.cdp('Network.emulateNetworkConditions', off ? OFF : ON);

// Đăng ký đẩy giả (endpoint 127.0.0.1 được chấp nhận khi máy chủ chưa chạy thật), khóa P-256 thật
const mkSub = (B, n) => B.ev(`(async () => {
  const k = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey));
  const b = (u) => btoa(String.fromCharCode(...u)).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
  return { endpoint: 'http://127.0.0.1:' + location.port + '/wp-flow-${n}', keys: { p256dh: b(raw), auth: b(crypto.getRandomValues(new Uint8Array(16))) } };
})()`);
const queue = (B, o) => B.ev(`window.__outbox.send(${JSON.stringify(o)}).then((r) => r, (e) => ({ error: true, status: e.status, message: e.message }))`);
const idb = (B) => B.ev(`new Promise((res) => { const r = indexedDB.open('bonedoc-outbox'); r.onsuccess = () => { const t = r.result.transaction(['items', 'keys']);
  const a = t.objectStore('items').getAll(), k = t.objectStore('keys').get('main');
  t.oncomplete = () => { r.result.close(); res({ items: a.result.map((x) => ({ id: x.id, userId: x.userId, key: x.key, label: x.label, status: x.status, json: JSON.stringify(x), bodyIsBinary: x.body && x.body.data instanceof ArrayBuffer })), hasKey: !!k.result, extractable: k.result && k.result.extractable }); }; }; })`);
const setUser = (B, id, userId) => B.ev(`new Promise((res) => { const r = indexedDB.open('bonedoc-outbox'); r.onsuccess = () => { const t = r.result.transaction('items', 'readwrite'); const s = t.objectStore('items');
  const g = s.get(${id}); g.onsuccess = () => { g.result.userId = ${userId}; s.put(g.result); }; t.oncomplete = () => { r.result.close(); res(true); }; }; })`);
const known = async (B, endpoint) => (await ST.api(B, 'POST', '/api/push/check', { endpoint })).data.known;
const bannerText = (B) => B.text('.wp-ob');

module.exports = async ({ B, base, step, shot, login }) => {
  await ST.mobile(B);

  await step('PWA: manifest /m.webmanifest (phạm vi /m/), biểu tượng, head của staff.html', async () => {
    await ST.login(B, base, login, 'dieuduong_kv1');
    const head = await B.ev(`({ manifest: document.querySelector('link[rel=manifest]')?.getAttribute('href'), apple: document.querySelector('link[rel=apple-touch-icon]')?.getAttribute('href'),
      theme: document.querySelector('meta[name=theme-color]')?.content })`);
    if (head.manifest !== '/m.webmanifest' || head.apple !== '/m-icon-192.png') throw new Error('head: ' + JSON.stringify(head));
    const m = await B.ev(`fetch('/m.webmanifest').then(async (r) => ({ status: r.status, type: r.headers.get('content-type'), j: await r.json() }))`);
    if (m.status !== 200 || !/manifest\+json|json/.test(m.type)) throw new Error('manifest: ' + JSON.stringify(m).slice(0, 200));
    const j = m.j;
    if (j.scope !== '/m/' || j.start_url !== '/m/' || j.display !== 'standalone' || j.name !== 'Bonedoc Nhân viên') throw new Error('nội dung manifest: ' + JSON.stringify(j).slice(0, 300));
    if (j.theme_color === '#0b6e4f') throw new Error('màu phải khác app bệnh nhân');
    if (!j.icons.some((i) => i.purpose === 'maskable' && i.sizes === '512x512')) throw new Error('thiếu biểu tượng maskable');
    for (const i of j.icons) {
      const r = await B.ev(`fetch(${JSON.stringify(i.src)}).then((r) => ({ status: r.status, type: r.headers.get('content-type') }))`);
      if (r.status !== 200 || r.type !== 'image/png') throw new Error('biểu tượng ' + i.src + ': ' + JSON.stringify(r));
    }
    const off = await B.ev(`fetch('/m-offline.html').then((r) => r.status)`);
    if (off !== 200) throw new Error('m-offline.html: ' + off);
    return `manifest + ${j.icons.length} biểu tượng + m-offline.html`;
  });

  await step('service worker /m-sw.js đăng ký với phạm vi /m/, không lưu đệm /api', async () => {
    const reg = await B.ev(`(async () => { for (let i = 0; i < 60; i++) { const r = await navigator.serviceWorker.getRegistration('/m/'); if (r && r.active) return { scope: r.scope, script: r.active.scriptURL, state: r.active.state }; await new Promise((x) => setTimeout(x, 200)); } return null; })()`);
    if (!reg) throw new Error('chưa có service worker đang chạy ở /m/');
    if (!/\/m\/$/.test(reg.scope) || !/\/m-sw\.js$/.test(reg.script)) throw new Error('đăng ký: ' + JSON.stringify(reg));
    await ST.api(B, 'GET', '/api/me');
    await B.ev(`fetch('/api/me', { credentials: 'same-origin' }).then((r) => r.status)`);
    const cached = await B.ev(`(async () => { const out = []; for (const k of await caches.keys()) { const c = await caches.open(k); for (const r of await c.keys()) out.push(new URL(r.url).pathname); } return out; })()`);
    if (cached.some((p) => p.startsWith('/api/'))) throw new Error('đệm có /api: ' + cached.join(','));
    return `${reg.scope} ${reg.script.split('/').pop()}; đệm: ${cached.join(', ') || '(trống)'}`;
  });

  await step('màn hình Tôi: thông báo đẩy, cài app, việc chờ gửi; không lỗi', async () => {
    await B.ev(`localStorage.setItem('wp.debug', '1')`);   // bật window.__outbox cho kịch bản
    await ST.open(B, base, 'me');
    const t = await B.text('[data-screen="me"]');
    for (const w of ['Thông báo đẩy', 'Việc chờ gửi', 'Đăng xuất']) if (!t.includes(w)) throw new Error('thiếu "' + w + '": ' + t.slice(0, 300));
    if (await B.exists('.wp-ob')) throw new Error('dải báo không được hiện khi có mạng và không có việc chờ');
    const api = await B.ev(`!!(window.__outbox && window.__outbox.send)`);
    if (!api) throw new Error('window.__outbox chưa có (wp.debug)');
    await shot('toi');
    return 'ok';
  });

  let nurse, subA, subB;
  await step('mất mạng: send() xếp hàng, dải báo "Đang mất mạng / Còn 1 việc chờ gửi", chống trùng theo key', async () => {
    nurse = (await ST.api(B, 'GET', '/api/me')).data.user.id;
    subA = await mkSub(B, 'a'); subB = await mkSub(B, 'b');
    await net(B, true);
    await B.waitFor(`!navigator.onLine`, 5000);
    const r1 = await queue(B, { method: 'POST', url: '/api/push/subscribe', body: subA, label: 'Thử hộp thư đi - bản cũ', key: 'wp:flow' });
    if (!r1.queued || !r1.id) throw new Error('phải xếp hàng khi mất mạng: ' + JSON.stringify(r1));
    const r2 = await queue(B, { method: 'POST', url: '/api/push/subscribe', body: subB, label: 'Thử hộp thư đi', key: 'wp:flow' });
    if (!r2.queued) throw new Error('lần 2: ' + JSON.stringify(r2));
    await B.waitFor(`document.querySelector('.wp-ob')?.innerText.includes('Còn')`, 5000);
    const t = await bannerText(B);
    if (!/Đang mất mạng/.test(t) || !/Còn 1 việc chờ gửi/.test(t)) throw new Error('dải báo: ' + t);
    if (await B.exists('.wp-ob .pa-btn')) throw new Error('không có nút Gửi lại khi mất mạng');
    const d = await idb(B);
    const mine = d.items.filter((x) => x.userId === nurse);
    if (mine.length !== 1 || mine[0].label !== 'Thử hộp thư đi') throw new Error('IndexedDB: chống trùng key sai: ' + JSON.stringify(d.items.map((x) => [x.id, x.label])));
    if (/wp-flow|127\.0\.0\.1|p256dh/.test(mine[0].json)) throw new Error('thân yêu cầu không được lưu dạng rõ: ' + mine[0].json.slice(0, 200));
    if (!mine[0].bodyIsBinary) throw new Error('thân yêu cầu phải là bản mã nhị phân');
    if (!d.hasKey || d.extractable !== false) throw new Error('khóa mã hóa phải có và không trích xuất được: ' + JSON.stringify({ hasKey: d.hasKey, extractable: d.extractable }));
    await shot('mat-mang');
    return t.replace(/\s+/g, ' ');
  });

  await step('có mạng lại: tự gửi việc chờ, dải báo biến mất, máy chủ nhận được', async () => {
    await net(B, false);
    if (!(await B.waitFor(`!document.querySelector('.wp-ob')`, 25000))) throw new Error('dải báo vẫn còn: ' + (await bannerText(B)));
    if (!(await known(B, subB.endpoint))) throw new Error('máy chủ chưa có đăng ký của việc chờ (bản mới nhất)');
    if (await known(B, subA.endpoint)) throw new Error('bản cũ cùng key không được gửi');
    const d = await idb(B);
    if (d.items.some((x) => x.userId === nurse)) throw new Error('hộp thư phải trống: ' + JSON.stringify(d.items.map((x) => x.label)));
    await ST.api(B, 'POST', '/api/push/unsubscribe', { endpoint: subB.endpoint });
    return 'đã gửi';
  });

  await step('còn mạng: lỗi 4xx của máy chủ không xếp hàng, ném lỗi cho màn hình', async () => {
    B.clearIssues?.();
    const r = await queue(B, { method: 'POST', url: '/api/push/subscribe', body: { endpoint: 'https://evil.example/x', keys: subA.keys }, label: 'Việc sai', key: 'wp:bad' });
    if (r.queued || !r.error || r.status !== 400) throw new Error('phải ném lỗi 400, không xếp hàng: ' + JSON.stringify(r));
    const d = await idb(B);
    if (d.items.some((x) => x.userId === nurse)) throw new Error('không được xếp hàng');
    return 'lỗi 400 (cố ý): ' + r.message;
  });

  await step('việc bị máy chủ từ chối khi gửi lại -> "không gửi được" (lý do) -> Bỏ có hỏi lại', async () => {
    await net(B, true);
    await B.waitFor(`!navigator.onLine`, 5000);
    const r = await queue(B, { method: 'POST', url: '/api/push/subscribe', body: { endpoint: 'https://evil.example/x', keys: subA.keys }, label: 'Việc sẽ bị từ chối', key: 'wp:rejected' });
    if (!r.queued) throw new Error('phải xếp hàng khi mất mạng: ' + JSON.stringify(r));
    await net(B, false);
    if (!(await B.waitFor(`document.querySelector('.wp-ob-fail')`, 25000))) throw new Error('không thấy dòng "không gửi được": ' + (await bannerText(B)));
    const t = await bannerText(B);
    if (!/1 việc không gửi được/.test(t)) throw new Error('dải báo: ' + t);
    await shot('khong-gui-duoc');
    await B.click('.wp-ob-fail');
    const sheet = await B.waitFor(`document.querySelector('[aria-label="Việc không gửi được"]')?.innerText`, 5000);
    if (!sheet || !sheet.includes('Việc sẽ bị từ chối') || !/không hợp lệ/i.test(sheet)) throw new Error('bảng trượt: ' + sheet);
    await ST.clickText(B, 'Bỏ', '[aria-label="Việc không gửi được"]');
    if (!(await B.waitFor(`document.querySelector('[aria-label="Bỏ việc không gửi được"]')`, 5000))) throw new Error('không hỏi lại trước khi Bỏ');
    await ST.clickText(B, 'Bỏ', '[aria-label="Bỏ việc không gửi được"]');
    if (!(await B.waitFor(`!document.querySelector('.wp-ob')`, 8000))) throw new Error('dải báo vẫn còn: ' + (await bannerText(B)));
    const d = await idb(B);
    if (d.items.some((x) => x.userId === nurse)) throw new Error('việc chưa bị xóa');
    return 'ok';
  });

  await step('đúng người: việc của người khác không hiện và không bị gửi bằng phiên này; trả lại đúng chủ thì gửi', async () => {
    const sub = await mkSub(B, 'c');
    await net(B, true);
    await B.waitFor(`!navigator.onLine`, 5000);
    const r = await queue(B, { method: 'POST', url: '/api/push/subscribe', body: sub, label: 'Việc của người khác', key: 'wp:other' });
    if (!r.queued) throw new Error('xếp hàng: ' + JSON.stringify(r));
    await setUser(B, r.id, nurse + 100000);   // giả lập việc do người khác xếp hàng trên máy dùng chung
    await net(B, false);
    await B.ev(`window.__outbox.flush()`);
    await B.settle(4000);
    if (await B.exists('.wp-ob')) throw new Error('việc của người khác hiện ở dải báo: ' + (await bannerText(B)));
    if (await known(B, sub.endpoint)) throw new Error('việc của người khác bị gửi bằng phiên này');
    const d = await idb(B);
    if (!d.items.some((x) => x.id === r.id)) throw new Error('việc của người khác phải còn trên máy');
    await setUser(B, r.id, nurse);
    await B.ev(`window.__outbox.flush()`);
    if (!(await B.waitFor(`!document.querySelector('.wp-ob')`, 15000))) throw new Error('dải báo vẫn còn');
    if (!(await known(B, sub.endpoint))) throw new Error('trả lại đúng chủ mà chưa gửi');
    await ST.api(B, 'POST', '/api/push/unsubscribe', { endpoint: sub.endpoint });
    return 'ok';
  });

  await step('màn hình Tôi vẫn đúng sau các bước; tải lại không lỗi', async () => {
    await ST.open(B, base, 'me');
    const t = await B.text('[data-screen="me"]');
    if (!/Việc chờ gửi/.test(t)) throw new Error('nội dung: ' + t.slice(0, 200));
    await shot('toi-cuoi');
    return 'ok';
  });
};
