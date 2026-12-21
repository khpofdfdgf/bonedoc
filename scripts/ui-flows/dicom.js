// Kịch bản DV: trình xem DICOM.
//  (1) Bác sĩ: tạo lượt khám + chỉ định CĐHA + đính kèm tệp DICOM (tạo bằng tests/fixtures/dicom.js) qua API, mở ở trang CĐHA (clin_imaging),
//      canvas có điểm ảnh khác nền, đổi WL/WW đổi ảnh, tệp nhiều khung đổi được khung, tệp nén (JPEG 2000) báo lỗi rõ.
//  (2) DicomViewer với một loạt nhiều ảnh: chưa có trang nào dùng nên kịch bản tự dựng một trang thử (vite, thư mục tạm) và một máy chủ
//      tĩnh cổng ngẫu nhiên: cuộn bằng con lăn/phím/thanh trượt, chọn mẫu CT, kéo WL, đảo màu, đo, phát cine, 390 px.
//   node scripts/ui-check.js --build --pages clin_imaging --users none --flow scripts/ui-flows/dicom.js --out "$env:KIROCREW_SCRATCH\w3-DV\flow"
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const zlib = require('node:zlib');
const { spawnSync } = require('node:child_process');
const { makeDicom, makeSeries } = require('../../tests/fixtures/dicom');

const ROOT = path.resolve(__dirname, '..', '..');

function makePng(w = 48, h = 32) {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xFFFFFFFF; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = (x * 255 / w) | 0; raw[o + 1] = (y * 255 / h) | 0; raw[o + 2] = 140; }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

module.exports = async ({ B, base, step, login, sleep, shot }) => {
  const stamp = Date.now().toString().slice(-6);
  const NAME = 'Lê Thị Dicom ' + stamp;
  const S = {};
  const call = (method, url, body) => B.ev(`fetch(${JSON.stringify(url)}, { method: ${JSON.stringify(method)}, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }, body: ${body === undefined ? 'undefined' : JSON.stringify(JSON.stringify(body))} }).then(async r => ({ status: r.status, data: await r.json().catch(() => ({})) }))`);
  const must = (r, what) => { if (r.status >= 300) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data).slice(0, 200)}`); return r.data; };
  const upload = async (name, buf) => {
    const up = must(await call('POST', `/api/clinical/encounters/${S.enc}/attachments`, { name, size: buf.length }), 'khởi tạo tệp ' + name);
    must(await call('PUT', `/api/clinical/attachments/${up.id}/parts/0`, { data: buf.toString('base64') }), 'tải phần tệp ' + name);
    must(await call('POST', `/api/clinical/attachments/${up.id}/complete`), 'hoàn tất tệp ' + name);
    return up.id;
  };
  const clickText = async (text, sel = 'button') => {
    const ok = await B.ev(`(() => { const el = [...document.querySelectorAll('[data-page] ${sel}')].find(b => !b.disabled && b.textContent.includes(${JSON.stringify(text)})); if (!el) return false; el.scrollIntoView({ block: 'center' }); el.click(); return true; })()`);
    if (!ok) throw new Error('Không thấy nút: ' + text);
    await sleep(400);
  };
  const open = async (key) => { await B.ev(`location.hash = '#${key}'`); await B.waitFor(`document.querySelector('[data-page="${key}"]')`); await sleep(400); };
  const setRange = (sel, v) => B.ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(String(v))}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  // Thống kê điểm ảnh canvas: số điểm khác điểm đầu (nền), số mức xám, mã băm
  const stats = (sel) => B.ev(`(() => { const c = document.querySelector(${JSON.stringify(sel)}); if (!c || !c.width) return null;
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, lv = new Set(); let n = 0, h = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i] !== d[0] || d[i + 1] !== d[1] || d[i + 2] !== d[2]) n++; lv.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2]); h = (h * 31 + d[i] + 7 * d[i + 1] + 13 * d[i + 2]) >>> 0; }
    return { w: c.width, h: c.height, n, levels: lv.size, hash: h }; })()`);

  // ================= (1) Màn hình CĐHA của bác sĩ =================
  await step('chuẩn bị: bệnh nhân, lượt khám, chỉ định CĐHA, 3 tệp DICOM (16 bit, 4 khung 8 bit, nén lạ) qua API', async () => {
    await B.reset();
    await login('tieptan_kv1');
    const p = must(await call('POST', '/api/reception/patients', { full_name: NAME, dob: '1979-08-09', gender: 'male', phone: '09' + String(Date.now()).slice(-8), consent: true }), 'tạo bệnh nhân');
    S.pid = p.id ?? p.patient?.id;
    const v = must(await call('POST', '/api/reception/visits', { patient_id: S.pid, reason: 'Ho kéo dài, chụp CT ngực' }), 'tạo lượt khám');
    S.visit = v.id ?? v.visit?.id;
    await B.reset();
    await login('bacsi_kv1');
    S.enc = must(await call('POST', `/api/clinical/visits/${S.visit}/start`), 'vào khám').encounter_id;
    await call('PUT', `/api/clinical/encounters/${S.enc}`, { dx_primary_icd: 'R05', dx_primary_text: 'Ho', reason: 'Ho kéo dài', history: 'Ho 3 tuần' });
    const svc = must(await call('GET', '/api/clinical/services'), 'dịch vụ');
    const img = svc.find((x) => x.category === 'imaging');
    if (!img) throw new Error('Thiếu dịch vụ imaging trong dữ liệu mẫu');
    S.order = must(await call('POST', `/api/clinical/encounters/${S.enc}/orders`, { service_id: img.id, confirm_warnings: true, confirm_duplicate: true }), 'chỉ định CĐHA').id;
    S.att16 = await upload('ct-16bit.dcm', makeDicom({ modality: 'CT', rows: 96, cols: 96, bits: 16, instance: 2 }));
    S.attMulti = await upload('sieu-am-4-khung.dcm', makeDicom({ modality: 'US', rows: 64, cols: 80, bits: 8, frames: 4, instance: 1 }));
    // tệp "nén lạ": đổi Transfer Syntax thành mã không biết (cùng độ dài) -> bộ đọc phải báo định dạng chưa hỗ trợ, không treo
    const raw = makeDicom({ rows: 16, cols: 16, bits: 16 });
    const at = raw.indexOf(Buffer.from('1.2.840.10008.1.2.1', 'latin1'));
    if (at < 0) throw new Error('fixture không có Transfer Syntax');
    raw.write('1.2.840.10008.1.2.9', at, 'latin1');
    S.attJ2k = await upload('nen-la.dcm', raw);
    return `BN ${S.pid}, bệnh án ${S.enc}, CĐHA ${S.order}, tệp ${S.att16}/${S.attMulti}/${S.attJ2k}`;
  });

  await step('CĐHA: mở chỉ định, liên kết 3 tệp, xem DICOM 16 bit: canvas có điểm ảnh khác nền', async () => {
    await open('clin_imaging');
    await B.waitFor(`document.body.innerText.includes(${JSON.stringify(NAME.slice(0, 12))})`);
    await clickText('Mở');
    if (!(await B.waitFor(`document.body.innerText.includes('Ảnh và PACS')`))) throw new Error('không mở được chỉ định');
    for (const id of [S.att16, S.attMulti, S.attJ2k]) {
      await B.type('[data-page="clin_imaging"] input[name=attachment_id]', String(id));
      await clickText('Liên kết ảnh');
      await B.waitFor(`document.body.innerText.includes('Tệp #${id}')`);
    }
    await B.ev(`[...document.querySelectorAll('[data-page="clin_imaging"] button')].filter(b => b.textContent.includes('Xem ảnh'))[0].click()`);
    const st = await B.waitFor(`(() => { const c = document.querySelector('[data-page="clin_imaging"] canvas'); return c && c.width === 96 ? 1 : 0; })()`);
    if (!st) throw new Error('canvas không hiện ảnh 96x96');
    const s = await stats('[data-page="clin_imaging"] canvas');
    await shot('cdha-dicom-16bit');
    if (!(s.n > 500 && s.levels > 8)) throw new Error('canvas gần như trơn: ' + JSON.stringify(s));
    S.s1 = s;
    return `canvas ${s.w}x${s.h}, ${s.n} điểm khác nền, ${s.levels} mức xám`;
  });

  await step('CĐHA: đổi WL/WW làm đổi ảnh; đảo màu đổi ảnh', async () => {
    const before = await stats('[data-page="clin_imaging"] canvas');
    const rs = '[data-page="clin_imaging"] .toolbar input[type=range]';
    const set = (i, v) => B.ev(`(() => { const el = document.querySelectorAll(${JSON.stringify(rs)})[${i}]; if (!el) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(String(v))}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    if (!(await set(1, 400))) throw new Error('không thấy thanh WW');       // cửa sổ hẹp: nhiều điểm bão hòa
    await sleep(300);
    const narrow = await stats('[data-page="clin_imaging"] canvas');
    if (narrow.hash === before.hash) throw new Error('đổi WW mà ảnh không đổi');
    if (!(narrow.levels < before.levels)) throw new Error(`WW hẹp phải ít mức xám hơn: ${narrow.levels} vs ${before.levels}`);
    await set(0, 3000);
    await sleep(300);
    const moved = await stats('[data-page="clin_imaging"] canvas');
    if (moved.hash === narrow.hash) throw new Error('đổi WC mà ảnh không đổi');
    await clickText('Đảo màu');
    await sleep(300);
    const inv = await stats('[data-page="clin_imaging"] canvas');
    if (inv.hash === moved.hash) throw new Error('đảo màu mà ảnh không đổi');
    await shot('cdha-dicom-wl');
    return `mức xám ${before.levels} -> ${narrow.levels}; hash đổi sau WC và đảo màu`;
  });

  await step('CĐHA: tệp siêu âm 4 khung: đổi khung bằng thanh trượt, ảnh đổi', async () => {
    await B.ev(`[...document.querySelectorAll('[data-page="clin_imaging"] button')].filter(b => b.textContent.includes('Xem ảnh'))[1].click()`);
    const ok = await B.waitFor(`(() => { const c = document.querySelector('[data-page="clin_imaging"] canvas'); return c && c.width === 80 && document.querySelector('[data-page="clin_imaging"] input[aria-label="Chọn khung ảnh"]') ? 1 : 0; })()`);
    if (!ok) throw new Error('không thấy canvas 80x64 + thanh chọn khung');
    const a = await stats('[data-page="clin_imaging"] canvas');
    await setRange('[data-page="clin_imaging"] input[aria-label="Chọn khung ảnh"]', 2);
    await sleep(300);
    const b = await stats('[data-page="clin_imaging"] canvas');
    if (a.hash === b.hash) throw new Error('đổi khung mà ảnh không đổi');
    if (!(await B.text('[data-page="clin_imaging"]')).includes('Khung 3/4')) throw new Error('nhãn khung không cập nhật');
    return `khung 1 -> 3 khác nhau (${a.n} / ${b.n} điểm khác nền)`;
  });

  await step('CĐHA: chú thích vẫn hoạt động trên ảnh DICOM (vẽ nét đỏ)', async () => {
    await B.type('[data-page="clin_imaging"] input[aria-label="Chú thích"]', 'Tổn thương');
    await B.ev(`(() => { const s = document.querySelector('[data-page="clin_imaging"] canvas'); const r = s.getBoundingClientRect();
      const ev = (t, x, y) => s.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 9, clientX: r.left + r.width * x, clientY: r.top + r.height * y }));
      ev('pointerdown', .2, .2); for (let i = 1; i <= 10; i++) ev('pointermove', .2 + i * .04, .2 + i * .04); ev('pointerup', .6, .6); })()`);
    await sleep(300);
    const red = await B.ev(`(() => { const c = document.querySelector('[data-page="clin_imaging"] canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 240 && d[i + 1] < 90 && d[i + 2] < 90) n++; return n; })()`);
    return red > 0 ? `${red} điểm chú thích` : false;
  });

  await step('CĐHA: tệp nén chưa hỗ trợ báo lỗi tiếng Việt, không treo', async () => {
    await B.ev(`[...document.querySelectorAll('[data-page="clin_imaging"] button')].filter(b => b.textContent.includes('Xem ảnh'))[2].click()`);
    const ok = await B.waitFor(`/chưa xem được|bị hỏng|không đọc/.test(document.body.innerText) ? 1 : 0`);
    const txt = await B.ev(`[...document.querySelectorAll('[data-page="clin_imaging"] p.muted')].map(p => p.innerText).join(' | ')`);
    if (!ok && !/DICOM|chưa|hỏng|nén/.test(txt)) throw new Error('không thấy thông báo lỗi: ' + txt);
    return txt.slice(0, 160);
  });

  // ================= (2) DicomViewer với loạt nhiều ảnh =================
  const work = fs.mkdtempSync(path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), 'dv-harness-'));
  let server;
  try {
    await step('DicomViewer: dựng trang thử (vite, thư mục tạm) và máy chủ tĩnh', async () => {
      const web = path.join(ROOT, 'web').replace(/\\/g, '/');
      const w = work.replace(/\\/g, '/');
      fs.writeFileSync(path.join(work, 'index.html'), '<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;padding:8px;font-family:sans-serif;background:#fff}</style></head><body><div id="root"></div><script type="module" src="./main.jsx"></script></body></html>');
      fs.writeFileSync(path.join(work, 'main.jsx'), `import { createRoot } from 'react-dom/client';
import DicomViewer from '${web}/src/ui/dicom/DicomViewer.jsx';
const f = (n, s, kind = 'dicom') => Array.from({ length: n }, (_, i) => ({ url: '/f/' + s + '/' + (i + 1), name: 'IM' + (i + 1), instance_no: n - i, kind }));
// instance_no đảo ngược: bộ xem phải sắp xếp lại theo số thứ tự ảnh
const series = [
  { key: 's-ct', label: 'CT ngực', modality: 'CT', files: f(8, 'ct') },
  { key: 's-mr', label: 'MR sọ não', modality: 'MR', files: f(4, 'mr') },
  { key: 's-us', label: 'Siêu âm tim', modality: 'US', files: f(1, 'us') },
  { key: 's-png', label: 'Ảnh chụp', modality: 'OT', files: f(1, 'png', 'image') },
  { key: 's-bad', label: 'Tệp hỏng', modality: 'OT', files: f(1, 'bad') },
];
createRoot(document.getElementById('root')).render(<DicomViewer series={series} height={Number(new URLSearchParams(location.search).get('h')) || 480} />);
`);
      fs.writeFileSync(path.join(work, 'vite.config.mjs'), `export default {
  root: ${JSON.stringify(w)}, logLevel: 'warn', esbuild: { jsx: 'automatic' },
  resolve: { alias: [{ find: /^react-dom(\\/.*)?$/, replacement: ${JSON.stringify(web + '/node_modules/react-dom')} + '$1' }, { find: /^react(\\/.*)?$/, replacement: ${JSON.stringify(web + '/node_modules/react')} + '$1' }] },
  server: { fs: { strict: false } },
  build: { outDir: ${JSON.stringify(w + '/dist')}, emptyOutDir: true, target: 'es2022' },
};
`);
      const r = spawnSync(process.execPath, [path.join(ROOT, 'web', 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--config', path.join(work, 'vite.config.mjs'), '--bypass-lock'], { cwd: path.join(ROOT, 'web'), encoding: 'utf8', timeout: 120000 });
      if (r.status !== 0) throw new Error('dựng trang thử lỗi: ' + (r.stderr || r.stdout).slice(-600));
      const ct = makeSeries({ count: 8, modality: 'CT', rows: 128, cols: 128, bits: 16 });
      const mr = makeSeries({ count: 4, modality: 'MR', rows: 64, cols: 64, bits: 16, windowCenter: 2000, windowWidth: 4000 });
      const us = makeDicom({ modality: 'US', rows: 60, cols: 90, bits: 8, frames: 6 });
      const files = {};
      ct.forEach((x) => { files['/f/ct/' + x.instance] = x.buf; });
      mr.forEach((x) => { files['/f/mr/' + x.instance] = x.buf; });
      files['/f/us/1'] = us;
      files['/f/png/1'] = makePng();
      files['/f/bad/1'] = Buffer.concat([Buffer.alloc(128), Buffer.from('DICM'), Buffer.alloc(40, 255)]);
      const dist = path.join(work, 'dist');
      server = http.createServer((q, res) => {
        const u = new URL(q.url, 'http://x').pathname;
        if (files[u]) { res.writeHead(200, { 'Content-Type': 'application/octet-stream' }); res.end(files[u]); return; }
        const rel = u === '/' ? 'index.html' : u.slice(1);
        const fp = path.join(dist, rel);
        if (!fp.startsWith(dist) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404); res.end(); return; }
        const ext = path.extname(fp);
        res.writeHead(200, { 'Content-Type': { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' }[ext] || 'application/octet-stream' });
        res.end(fs.readFileSync(fp));
      });
      await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
      S.harness = `http://127.0.0.1:${server.address().port}/`;
      return S.harness;
    });

    const V = '[data-testid="dicom-viewer"]';
    const cv = `${V} canvas`;
    const ov = (cls) => B.text(`${V} .dcm-${cls}`);
    const key = async (k, extra = {}) => {
      await B.ev(`document.querySelector('${V} .dcm-stage').focus()`);
      await B.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k, ...extra });
      await B.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, ...extra });
      await sleep(200);
    };
    const center = async () => B.ev(`(() => { const r = document.querySelector('${V} .dcm-stage').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
    // Điểm không đen trong canvas (đã vẽ ảnh)
    const lit = () => B.ev(`(() => { const c = document.querySelector('${cv}'); if (!c || !c.width) return 0; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 30) n++; return n; })()`);

    await step('DicomViewer: mở loạt CT 8 ảnh, canvas có điểm ảnh, không lộ tên bệnh nhân', async () => {
      await B.goto(S.harness);
      const ok = await B.waitFor(`document.querySelector('${V} .dcm-ov.dcm-tr') && document.querySelector('${V} .dcm-ov.dcm-tr').innerText.includes('Ảnh 1/8')`, 15000);
      if (!ok) throw new Error('không dựng được loạt CT: ' + (await B.text('body')).slice(0, 200));
      await sleep(400);
      const n = await lit();
      if (n < 1000) throw new Error('canvas gần như đen: ' + n);
      const txt = await B.text(V);
      if (/NGUYEN|BN000001|1990|AN\b/.test(txt)) throw new Error('lộ thông tin bệnh nhân trên trình xem');
      await shot('viewer-ct');
      return `${n} điểm sáng; "${(await ov('tr')).replace(/\s+/g, ' ')}", ${(await ov('bl'))}`;
    });

    await step('DicomViewer: con lăn, phím và thanh trượt đổi lát cắt (ảnh đổi)', async () => {
      const c = await center();
      const h0 = (await stats(cv)).hash;
      await B.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: c.x, y: c.y, deltaX: 0, deltaY: 100 });
      await sleep(250);
      if (!(await ov('tr')).includes('Ảnh 2/8')) throw new Error('con lăn không sang ảnh 2: ' + (await ov('tr')));
      const h1 = (await stats(cv)).hash;
      if (h1 === h0) throw new Error('ảnh không đổi sau khi cuộn');
      await key('ArrowDown');
      await key('ArrowDown');
      if (!(await ov('tr')).includes('Ảnh 4/8')) throw new Error('phím mũi tên xuống không đổi ảnh: ' + (await ov('tr')));
      await key('End');
      if (!(await ov('tr')).includes('Ảnh 8/8')) throw new Error('End không tới ảnh cuối');
      await key('Home');
      await setRange(`${V} input[aria-label="Cuộn ảnh trong loạt"]`, 5);
      await sleep(250);
      if (!(await ov('tr')).includes('Ảnh 6/8')) throw new Error('thanh trượt không đổi ảnh: ' + (await ov('tr')));
      return 'con lăn, ArrowDown, End/Home, thanh trượt đều đúng';
    });

    await step('DicomViewer: mẫu CT phổi/xương, kéo chuột chỉnh WL, đảo màu, đặt lại', async () => {
      const a = await stats(cv);
      await B.select(`${V} select[aria-label="Mẫu cửa sổ CT"]`, 'lung');
      await sleep(250);
      const lung = await stats(cv);
      if (lung.hash === a.hash) throw new Error('mẫu CT phổi không đổi ảnh');
      if (!(await ov('bl')).includes('WL -600') || !(await ov('bl')).includes('WW 1500')) throw new Error('nhãn WL sai: ' + (await ov('bl')));
      await B.select(`${V} select[aria-label="Mẫu cửa sổ CT"]`, 'bone');
      await sleep(200);
      if (!(await ov('bl')).includes('WL 300')) throw new Error('mẫu xương sai: ' + (await ov('bl')));
      const bone = await stats(cv);
      const c = await center();
      await B.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: c.x, y: c.y, button: 'left', buttons: 1, clickCount: 1, pointerType: 'mouse' });
      for (let i = 1; i <= 8; i++) await B.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c.x + i * 6, y: c.y + i * 10, button: 'left', buttons: 1 });
      await B.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c.x + 48, y: c.y + 80, button: 'left', buttons: 0, clickCount: 1 });
      await sleep(250);
      const drag = await stats(cv);
      if (drag.hash === bone.hash) throw new Error('kéo chuột không đổi WL: ' + (await ov('bl')));
      await key('i');
      const inv = await stats(cv);
      if (inv.hash === drag.hash) throw new Error('đảo màu không đổi ảnh');
      await B.click(`${V} .dcm-bar button[title^="Đặt lại"]`);
      await sleep(250);
      const reset = await stats(cv);
      if (reset.hash !== a.hash) throw new Error('đặt lại không về ảnh ban đầu');
      return 'mẫu phổi/xương, kéo WL, đảo màu và đặt lại đều đúng';
    });

    await step('DicomViewer: phóng to bằng Ctrl+con lăn, kéo ảnh, đo khoảng cách (mm)', async () => {
      const c = await center();
      const a = await stats(cv);
      await B.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: c.x, y: c.y, deltaX: 0, deltaY: -100, modifiers: 2 });
      await sleep(250);
      if (!(await ov('br')).match(/1[1-9]\d%|[2-9]\d\d%/)) throw new Error('độ phóng không tăng: ' + (await ov('br')));
      const z = await stats(cv);
      if (z.hash === a.hash) throw new Error('phóng mà ảnh không đổi');
      await B.click(`${V} .dcm-group button[aria-pressed]:nth-of-type(5)`);   // công cụ Đo
      const before = await B.ev(`(() => { const c = document.querySelector('${cv}'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] > 180 && d[i + 2] < 80) n++; return n; })()`);
      await B.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: c.x - 40, y: c.y, button: 'left', buttons: 1, clickCount: 1 });
      for (let i = 1; i <= 6; i++) await B.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c.x - 40 + i * 12, y: c.y, button: 'left', buttons: 1 });
      await B.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c.x + 32, y: c.y, button: 'left', buttons: 0, clickCount: 1 });
      await sleep(250);
      const after = await B.ev(`(() => { const c = document.querySelector('${cv}'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] > 180 && d[i + 2] < 80) n++; return n; })()`);
      if (!(after > before + 30)) throw new Error(`không thấy đường đo màu vàng (${before} -> ${after})`);
      await B.click(`${V} .dcm-group button[aria-pressed]:nth-of-type(1)`);
      await B.click(`${V} .dcm-bar button[title^="Đặt lại"]`);
      return `đường đo: ${after - before} điểm vàng`;
    });

    await step('DicomViewer: phát cine tự chuyển ảnh, dừng được', async () => {
      await key('Home');
      const p0 = await ov('tr');
      await B.select(`${V} select[aria-label^="Tốc độ phát"]`, '25');
      await B.ev(`[...document.querySelectorAll('${V} button')].find(b => b.textContent.trim() === 'Phát').click()`);
      await sleep(900);
      const p1 = await ov('tr');
      if (p1 === p0) throw new Error('cine không chuyển ảnh');
      await B.ev(`[...document.querySelectorAll('${V} button')].find(b => b.textContent.trim() === 'Dừng').click()`);
      await sleep(200);
      const p2 = await ov('tr'); await sleep(400);
      if ((await ov('tr')) !== p2) throw new Error('bấm Dừng mà ảnh vẫn chạy');
      return `${p0.replace(/\s+/g, ' ')} -> ${p1.replace(/\s+/g, ' ')}`;
    });

    await step('DicomViewer: chuyển loạt MR, siêu âm nhiều khung, ảnh PNG, tệp hỏng', async () => {
      const pick = async (label) => { await B.ev(`[...document.querySelectorAll('${V} .dcm-series')].find(b => b.textContent.includes(${JSON.stringify(label)})).click()`); await sleep(500); };
      await pick('MR sọ não');
      if (!(await B.waitFor(`document.querySelector('${V} .dcm-tr').innerText.includes('Ảnh 1/4')`))) throw new Error('loạt MR không mở được');
      if ((await B.exists(`${V} select[aria-label="Mẫu cửa sổ CT"]`))) throw new Error('loạt MR không được có mẫu CT');
      if ((await lit()) < 300) throw new Error('MR canvas đen');
      await pick('Siêu âm tim');
      if (!(await B.waitFor(`document.querySelector('${V} .dcm-tr').innerText.includes('Ảnh 1/6')`))) throw new Error('siêu âm 6 khung không đếm đúng: ' + (await ov('tr')));
      await key('ArrowDown'); await key('ArrowDown');
      if (!(await ov('tr')).includes('Ảnh 3/6')) throw new Error('cuộn khung trong một tệp không đúng');
      await pick('Ảnh chụp');
      if (!(await B.waitFor(`(() => { const c = document.querySelector('${cv}'); return c && c.width > 0; })()`)) || (await lit()) < 300) throw new Error('ảnh PNG không hiện');
      await pick('Tệp hỏng');
      const err = await B.waitFor(`(document.querySelector('${V} .dcm-msg') || {}).innerText`);
      if (!err || !/DICOM|bị hỏng|không|ảnh/i.test(err)) throw new Error('tệp hỏng không báo lỗi: ' + err);
      await shot('viewer-loi');
      return 'lỗi hiển thị: ' + String(err).replace(/\s+/g, ' ').slice(0, 80);
    });

    await step('DicomViewer ở 390 px: không tràn ngang, nút đủ cao, danh sách loạt cuộn ngang', async () => {
      await B.viewport({ w: 390, h: 844, mobile: true });
      await B.goto(S.harness + '?h=520');
      if (!(await B.waitFor(`document.querySelector('${V} .dcm-tr') && document.querySelector('${V} .dcm-tr').innerText.includes('Ảnh 1/8')`, 15000))) throw new Error('không dựng được ở 390 px');
      await sleep(500);
      const m = await B.ev(`(() => { const r = document.querySelector('${V}').getBoundingClientRect(); const btn = [...document.querySelectorAll('${V} .dcm-btn')].map(b => b.getBoundingClientRect().height); const dc = document.querySelector('${V} .dcm-stage canvas').getBoundingClientRect();
        return { docW: document.documentElement.scrollWidth, vw: innerWidth, w: Math.round(r.width), minBtn: Math.round(Math.min(...btn)), cw: Math.round(dc.width), ch: Math.round(dc.height), tool: [...document.querySelectorAll('${V} .dcm-group button[aria-pressed="true"]')][0]?.textContent }; })()`);
      await shot('viewer-390');
      await B.viewport({ w: 1366, h: 860, mobile: false });
      if (m.docW > m.vw + 1) throw new Error('trang tràn ngang: ' + JSON.stringify(m));
      if (m.minBtn < 44) throw new Error('nút thấp hơn 44 px trên cảm ứng: ' + JSON.stringify(m));
      if (m.ch < 150) throw new Error('vùng ảnh quá thấp: ' + JSON.stringify(m));
      if (m.tool !== 'Cuộn') throw new Error('trên cảm ứng công cụ mặc định phải là Cuộn: ' + m.tool);
      return JSON.stringify(m);
    });
  } finally {
    if (server) await new Promise((ok) => server.close(ok));
    try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* bỏ qua */ }
  }
};
