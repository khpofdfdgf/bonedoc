const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const pdf = require('../core/pdf');

const FONT_DIR = path.join(__dirname, '..', 'assets', 'fonts', 'be-vietnam-pro');

// ---- Bộ đọc PDF tối giản cho test: xref, đối tượng, luồng, ToUnicode ----
function readPdf(buf) {
  const s = buf.toString('latin1');
  assert.ok(s.startsWith('%PDF-1.'), 'đầu tệp');
  assert.ok(s.trimEnd().endsWith('%%EOF'), 'cuối tệp');
  const sx = Number(/startxref\n(\d+)\n%%EOF\n?$/.exec(s)[1]);
  assert.equal(s.slice(sx, sx + 4), 'xref', 'startxref trỏ đúng vào bảng xref');
  const m = /^xref\n0 (\d+)\n/.exec(s.slice(sx));
  const n = Number(m[1]);
  const entries = [];
  let p = sx + m[0].length;
  for (let i = 0; i < n; i++, p += 20) entries.push(s.slice(p, p + 20));
  assert.equal(entries[0], '0000000000 65535 f \n');
  const objs = [];
  for (let i = 1; i < n; i++) {
    assert.match(entries[i], /^\d{10} 00000 n \n$/, 'mỗi dòng xref dài đúng 20 byte');
    const off = Number(entries[i].slice(0, 10));
    assert.equal(s.slice(off, off + `${i} 0 obj`.length), `${i} 0 obj`, `đối tượng ${i} đúng vị trí byte`);
    const end = s.indexOf('\nendobj', off);
    const body = s.slice(off + `${i} 0 obj\n`.length, end);
    const sm = /^([\s\S]*?)\nstream\n/.exec(body);
    let data = null;
    if (sm) {
      const len = Number(/\/Length (\d+)/.exec(sm[1])[1]);
      const start = off + `${i} 0 obj\n`.length + sm[0].length;
      data = buf.subarray(start, start + len);
      assert.equal(s.slice(start + len, start + len + 10), '\nendstream', 'Length luồng đúng');
      if (/\/FlateDecode/.test(sm[1])) data = zlib.inflateSync(data);
      objs[i] = { dict: sm[1], data };
    } else objs[i] = { dict: body, data: null };
  }
  assert.match(s.slice(sx), new RegExp(`/Size ${n} `));
  return { s, objs };
}
// Giải chữ trong luồng nội dung bằng ToUnicode của phông tương ứng (tên phông F1 / F2 -> đối tượng Type0)
function textOf(doc) {
  const { objs } = doc, res = [];
  const type0 = {};
  objs.forEach((o, i) => { if (o && /\/Subtype \/Type0/.test(o.dict)) type0[/BaseFont \/(\w+\+\w+)/.exec(o.dict)[1]] = o; });
  const maps = {};
  for (const [name, o] of Object.entries(type0)) {
    const tu = objs[Number(/\/ToUnicode (\d+) 0 R/.exec(o.dict)[1])].data.toString('latin1'), map = new Map();
    for (const blk of tu.matchAll(/beginbfchar\n([\s\S]*?)\nendbfchar/g)) for (const l of blk[1].split('\n')) {
      const [a, b] = [...l.matchAll(/<([0-9A-F]+)>/gi)].map(x => x[1]);
      map.set(parseInt(a, 16), Buffer.from(b, 'hex').swap16().toString('utf16le'));
    }
    maps[name.includes('Bold') ? 'F2' : 'F1'] = map;
  }
  for (const o of objs) {
    if (!o || !o.data || /Length1|Subtype/.test(o.dict)) continue;
    const t = o.data.toString('latin1');
    if (!t.includes(' Tf ')) continue;
    const lines = [];
    for (const m of t.matchAll(/\/(F[12]) [\d.]+ Tf [^<]*<([0-9a-f]*)> Tj/g)) {
      lines.push([...m[2].matchAll(/.{4}/g)].map(x => maps[m[1]].get(parseInt(x[0], 16)) ?? '\uFFFD').join(''));
    }
    res.push(lines);
  }
  return res;
}

test('phông: tệp Be Vietnam Pro có chữ ký TrueType, OFL kèm theo, có glyph chữ Việt', () => {
  for (const f of ['BeVietnamPro-Regular.ttf', 'BeVietnamPro-Bold.ttf']) {
    const b = fs.readFileSync(path.join(FONT_DIR, f));
    assert.equal(b.readUInt32BE(0), 0x00010000);
    const font = pdf._internal.parseTtf(b);
    for (const ch of 'ạươđỹẫỏỵ') assert.ok(pdf._internal.glyphOf(font, ch.codePointAt(0)).gid > 0, `glyph ${ch} trong ${f}`);
  }
  assert.match(fs.readFileSync(path.join(FONT_DIR, 'OFL.txt'), 'utf8'), /SIL OPEN FONT LICENSE/i);
});

test('PDF hợp lệ: xref đúng vị trí byte, startxref, thông tin tài liệu, A4, chữ Việt giải đúng qua ToUnicode', () => {
  const doc = pdf.create({ title: 'Hợp đồng lao động', author: 'Bonedoc' });
  doc.heading('HỢP ĐỒNG LAO ĐỘNG', 1);
  doc.text('Nguyễn Thị Hương – Bác sĩ răng hàm mặt: ạ ư ơ đ ỹ ẫ ỏ ỵ');
  doc.text('Đậm', { bold: true, align: 'right', color: '#cc0000' });
  doc.footer();
  const buf = doc.end();
  assert.ok(Buffer.isBuffer(buf));
  const r = readPdf(buf);
  assert.match(r.s, /\/Producer \(Bonedoc\)/);
  assert.match(r.s, /\/MediaBox \[0 0 595\.28 841\.89\]/);
  assert.ok(r.s.includes('/Title <FEFF'), 'Title là UTF-16BE');
  assert.match(r.s, /\/CIDToGIDMap \/Identity/);
  assert.match(r.s, /\/Encoding \/Identity-H/);
  const lines = textOf(r).flat();
  assert.ok(lines.includes('HỢP ĐỒNG LAO ĐỘNG'), lines.join('|'));
  assert.ok(lines.includes('Nguyễn Thị Hương – Bác sĩ răng hàm mặt: ạ ư ơ đ ỹ ẫ ỏ ỵ'));
  assert.ok(lines.includes('Đậm'));
  assert.ok(lines.includes('Trang 1/1'));
});

test('chữ đưa vào được chuẩn hóa NFC (tổ hợp dấu rời giải ra chữ dựng sẵn)', () => {
  const doc = pdf.create({});
  doc.text('Tie\u0302\u0301ng Vie\u0323\u0302t');   // tổ hợp rời
  const lines = textOf(readPdf(doc.end())).flat();
  assert.deepEqual(lines, ['Tiếng Việt']);
});

test('tập con phông nhỏ hơn phông gốc nhiều và vẫn là TrueType', () => {
  const doc = pdf.create({});
  doc.text('Xin chào Việt Nam ạ ơ ư đ');
  const r = readPdf(doc.end()), ff = r.objs.find(o => o && /\/Length1 /.test(o.dict));
  const orig = fs.statSync(path.join(FONT_DIR, 'BeVietnamPro-Regular.ttf')).size;
  assert.equal(ff.data.readUInt32BE(0), 0x00010000);
  assert.ok(ff.data.length < orig / 3, `tập con ${ff.data.length} B so với gốc ${orig} B`);
  assert.equal(Number(/\/Length1 (\d+)/.exec(ff.dict)[1]), ff.data.length);
  // phông đậm chỉ nhúng khi dùng
  assert.equal(r.objs.filter(o => o && /Subtype \/Type0/.test(o.dict)).length, 1);
  const d2 = pdf.create({}); d2.text('a'); d2.text('b', { bold: true });
  assert.equal(readPdf(d2.end()).objs.filter(o => o && /Subtype \/Type0/.test(o.dict)).length, 2);
});

test('xuống dòng theo bề rộng; từ rất dài bị cắt theo ký tự, không treo', () => {
  const doc = pdf.create({});
  doc.text('lorem ipsum '.repeat(200));
  doc.text('Đ'.repeat(5000));
  const t = Date.now(), buf = doc.end();
  assert.ok(Date.now() - t < 5000);
  const lines = textOf(readPdf(buf)).flat();
  assert.ok(lines.length > 40);
  assert.ok(lines.every(l => l.length < 200));
});

test('bảng dài tự sang trang và lặp tiêu đề; có đầu / chân trang "Trang x/y"', () => {
  const doc = pdf.create({ title: 'Bảng' });
  doc.header(() => ({ left: 'Phòng khám Bonedoc', right: 'Bí mật' })).footer();
  doc.heading('Danh sách');
  const rows = Array.from({ length: 120 }, (_, i) => [String(i + 1), 'Nhân viên ' + (i + 1), i * 1000]);
  doc.table({ columns: [{ label: 'STT', width: 1 }, { label: 'Họ tên', width: 4 }, { label: 'Số tiền', width: 2, align: 'right' }], rows, zebra: true });
  const r = readPdf(doc.end()), pages = textOf(r);
  assert.ok(pages.length >= 3, 'nhiều trang: ' + pages.length);
  for (const [i, p] of pages.entries()) {
    assert.ok(p.includes('Họ tên'), `trang ${i + 1} có tiêu đề bảng`);
    assert.ok(p.includes(`Trang ${i + 1}/${pages.length}`));
    assert.ok(p.includes('Phòng khám Bonedoc'));
  }
  assert.match(r.s, new RegExp(`/Count ${pages.length} `));
  assert.ok(pages.flat().includes('Nhân viên 120'));
});

test('bảng nhận dòng dạng đối tượng và ô rất dài không làm lặp vô hạn', () => {
  const doc = pdf.create({});
  doc.table({ columns: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }], rows: [{ a: 'x'.repeat(100000), b: null }, { a: 'ô' }] });
  const pages = textOf(readPdf(doc.end()));
  assert.ok(pages.length >= 1 && pages.length < 10);
});

// JPEG tối thiểu: SOI + SOF0 (8 bit, 3 thành phần) + EOI. Đủ cho việc nhúng (không giải mã).
const jpeg = (w, h, comps = 3) => {
  const sof = Buffer.from([0xFF, 0xC0, 0, 8 + comps * 3, 8, h >> 8, h & 255, w >> 8, w & 255, comps, ...Array.from({ length: comps }, (_, i) => [i + 1, 0x11, 0]).flat()]);
  return Buffer.concat([Buffer.from([0xFF, 0xD8]), sof, Buffer.from([0xFF, 0xD9])]);
};
test('ảnh JPEG: nhúng DCTDecode, đúng kích thước; ảnh hỏng bị từ chối', () => {
  const doc = pdf.create({}), img = jpeg(200, 100);
  doc.image(img, { width: 100 }).image(img, { width: 100 });
  const r = readPdf(doc.end());
  const im = r.objs.filter(o => o && /\/Subtype \/Image/.test(o.dict));
  assert.equal(im.length, 1, 'cùng một ảnh nhúng một lần');
  assert.match(im[0].dict, /\/Width 200 \/Height 100 \/ColorSpace \/DeviceRGB \/BitsPerComponent 8 \/Filter \/DCTDecode/);
  assert.deepEqual(im[0].data, img);
  assert.ok(r.objs.some(o => o && o.data && /^q 100 0 0 50 /m.test(o.data.toString('latin1'))));
  assert.throws(() => pdf.create({}).image(Buffer.from('không phải ảnh')), /JPEG/);
  assert.throws(() => pdf.create({}).image(jpeg(10, 10, 4)), /JPEG/);
});

test('giới hạn: số trang, bảng quá nhiều dòng, tài liệu đã kết thúc', () => {
  const d = pdf.create({ maxPages: 3 });
  assert.throws(() => { for (let i = 0; i < 10; i++) d.pageBreak(); }, /vượt quá 3 trang/);
  assert.throws(() => pdf.create({}).table({ columns: [{ label: 'a' }], rows: new Array(20001).fill(['x']) }), /quá nhiều dòng/);
  assert.throws(() => pdf.create({}).table({ columns: [], rows: [] }), /ít nhất một cột/);
  const e = pdf.create({}); e.end();
  assert.throws(() => e.text('x'), /đã kết thúc/);
  assert.throws(() => pdf.create({}).text('x'.repeat(500000)), /quá dài/);
  assert.throws(() => pdf.create({ margins: 400 }), /Lề/);
});

test('chuỗi lạ: ký tự điều khiển, emoji, ngoặc và gạch chéo không làm hỏng tệp', () => {
  const doc = pdf.create({ title: 'a)(\\b\u0000', author: '😀' });
  doc.text('a(b)c\\d \u0000\u0001\u202E 😀 漢字 \t tab \r\n dòng hai');
  doc.text(null); doc.text(undefined); doc.text(12345);
  const r = readPdf(doc.end());
  const lines = textOf(r).flat();
  assert.ok(lines[0].startsWith('a(b)c\\d '), lines.join('|'));
  assert.ok(lines.map(l => l.trim()).includes('dòng hai'));
  assert.ok(lines.includes('12345'));
});

test('tài liệu rỗng vẫn là PDF một trang', () => {
  const r = readPdf(pdf.create({}).end());
  assert.match(r.s, /\/Count 1 /);
});
