// Tải và giải tệp cho DicomViewer: hàng đợi ưu tiên (4 tải song song), bộ đệm giới hạn dung lượng (LRU).
import { decodeFrames, inflateDeflated } from './parse.js';
import { frameBytes, normalizeFrame } from './render.js';
import { assertImageSize } from './imgsize.js';

// Tải mặc định: cookie phiên + header chống CSRF của app nhân viên (X-Clinic lấy từ localStorage nếu có).
export async function defaultLoad(url) {
  const headers = { 'X-Requested-With': 'clinic' };
  try { const c = localStorage.getItem('clinic'); if (c) headers['X-Clinic'] = c; } catch { /* chế độ riêng tư */ }
  const r = await fetch(url, { credentials: 'same-origin', headers });
  if (!r.ok) throw new Error(`Không tải được tệp (mã ${r.status}).`);
  return r.arrayBuffer();
}

const isDicom = (buf) => {
  const u = new Uint8Array(buf, 0, Math.min(buf.byteLength, 132));
  return u.length >= 132 && u[128] === 0x44 && u[129] === 0x49 && u[130] === 0x43 && u[131] === 0x4D;
};

// Biến ArrayBuffer thành { frames: [khung chuẩn hóa], bytes }. Ném Error(tiếng Việt) khi không xem được.
export async function decodeBuffer(buf, file = {}) {
  if (file.kind === 'image' || (file.kind !== 'dicom' && !isDicom(buf))) {
    const head = new Uint8Array(buf, 0, Math.min(buf.byteLength, 4 * 1024 * 1024));
    if ((head[0] === 0xFF && head[1] === 0xD8) || (head[0] === 0x89 && head[1] === 0x50)) assertImageSize(head);   // JPEG / PNG: chặn ảnh khai báo kích thước khổng lồ TRƯỚC khi giải mã
    if (typeof createImageBitmap !== 'function') throw new Error('Trình duyệt không hiển thị được ảnh này.');
    let bmp;
    try { bmp = await createImageBitmap(new Blob([buf])); } catch { throw new Error('Tệp không phải ảnh hợp lệ.'); }
    const dec = { kind: 'bitmap', frames: [Promise.resolve(bmp)], pixelSpacing: null };
    const f = await normalizeFrame(dec, 0);
    return { frames: [f], bytes: frameBytes(f) };
  }
  let dec;
  try { dec = decodeFrames(await inflateDeflated(buf)); } catch (e) { throw new Error(e?.message || 'Không giải nén được tệp DICOM.'); }
  if (!dec.ok) throw new Error(dec.error);
  const frames = [];
  let bytes = 0;
  for (let i = 0; i < dec.count; i++) {
    try { frames.push(await normalizeFrame(dec, i)); } catch (e) { throw new Error(dec.kind === 'bitmap' ? 'Trình duyệt không giải mã được ảnh JPEG này.' : (e?.message || 'Không giải được khung ảnh.')); }
    bytes += frameBytes(frames[i]);
  }
  return { frames, bytes };
}

export class Loader {
  constructor({ load = defaultLoad, concurrency = 4, maxBytes = 192 * 1024 * 1024, onChange = () => {} } = {}) {
    this.load = load; this.concurrency = concurrency; this.maxBytes = maxBytes; this.onChange = onChange;
    this.cache = new Map();   // url -> { state: 'loading'|'ok'|'error', entry?, error?, bytes }
    this.queue = []; this.active = 0; this.pins = new Set(); this.current = null; this.dead = false;
  }
  peek(url) { return this.cache.get(url); }
  state(url) { return this.cache.get(url)?.state; }
  get(url) {
    const c = this.cache.get(url);
    if (c) { this.cache.delete(url); this.cache.set(url, c); }   // đánh dấu vừa dùng
    return c;
  }
  // items: [{ url, file }] theo thứ tự ưu tiên. Chỉ tải những mục chưa có; danh sách cũ chưa bắt đầu bị thay.
  request(items, current) {
    this.current = current ?? items[0]?.url ?? null;
    this.pins = new Set(items.map((x) => x.url));
    this.queue = items.filter((x) => !this.cache.has(x.url));
    this.pump();
  }
  retry(url) { const c = this.cache.get(url); if (c?.state === 'error') this.cache.delete(url); }
  dispose() { this.dead = true; this.queue = []; this.cache.clear(); }
  pump() {
    while (!this.dead && this.active < this.concurrency && this.queue.length) {
      const it = this.queue.shift();
      if (this.cache.has(it.url)) continue;
      this.cache.set(it.url, { state: 'loading', bytes: 0 });
      this.active++;
      this.run(it);
    }
  }
  async run(it) {
    let res;
    try {
      const buf = await this.load(it.url);
      res = { state: 'ok', entry: await decodeBuffer(buf, it.file), error: null };
      res.bytes = res.entry.bytes;
    } catch (e) {
      res = { state: 'error', error: e?.message || 'Không tải được ảnh.', bytes: 0 };
    }
    this.active--;
    if (this.dead) return;
    this.cache.set(it.url, res);
    this.evict();
    this.onChange();
    this.pump();
  }
  evict() {
    let total = 0;
    for (const c of this.cache.values()) total += c.bytes;
    for (const pass of [0, 1]) {
      for (const [url, c] of this.cache) {
        if (total <= this.maxBytes) return;
        if (c.state !== 'ok' || url === this.current || (pass === 0 && this.pins.has(url))) continue;
        this.cache.delete(url); total -= c.bytes;
      }
    }
  }
}
