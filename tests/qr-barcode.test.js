// QR: mã vạch một chiều (EAN-13, EAN-8, UPC-A, Code 128), bộ tạo Code 128 và gs1.js.
//   node --test --no-warnings tests/qr-barcode.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const B = require('./fixtures/barcode');
const E = require('./fixtures/qr-encode');

const SRC = (f) => pathToFileURL(path.join(__dirname, '..', 'web', 'src', 'ui', 'scan', f)).href;
let decode1D, C, G;
test.before(async () => {
  ({ decode1D } = await import(SRC('barcode1d.js')));
  C = await import(SRC('code128.js'));
  G = await import(SRC('gs1.js'));
});
const rows = [];
const stat = (group, ok) => { let g = rows.find((r) => r.group === group); if (!g) rows.push(g = { group, ok: 0, n: 0 }); g.n++; if (ok) g.ok++; };
const dec = (img, formats) => decode1D(img, formats);

// ---------- Code 128: bảng và bộ tạo ----------
test('QR: Code 128 bảng mẫu: 107 mẫu khác nhau, mỗi ký hiệu 11 mô-đun, tổng vạch chẵn', () => {
  assert.equal(C.CODE128.length, 107);
  assert.equal(new Set(C.CODE128).size, 107);
  C.CODE128.slice(0, 106).forEach((p, v) => {
    const w = [...p].map(Number);
    assert.equal(w.length, 6, 'ký hiệu ' + v);
    assert.equal(w.reduce((a, b) => a + b, 0), 11, 'ký hiệu ' + v);
    assert.equal((w[0] + w[2] + w[4]) % 2, 0, 'tổng vạch ký hiệu ' + v);
  });
  assert.equal([...C.CODE128[106]].map(Number).reduce((a, b) => a + b, 0), 13);
  assert.equal(C.CODE128[33], '111323');   // 'A' (bộ B), ví dụ trong Wikipedia: 10100011000
});
test('QR: Code 128 bộ tạo: bộ A/B/C, chữ số kiểm tra, bit', () => {
  // "PJJ123C" bắt đầu bằng bộ A có chữ số kiểm tra 54 (ví dụ Wikipedia); bộ B thì +1
  const s = C.code128Symbols('PJJ123C');
  assert.deepEqual(s, [104, 48, 42, 42, 17, 18, 19, 35, 55]);
  assert.deepEqual(C.code128Symbols('12345678'), [105, 12, 34, 56, 78, (105 + 12 + 68 + 168 + 312) % 103]);
  const a = C.code128Symbols('ab\u0001');     // ký tự điều khiển phải đổi sang bộ A
  assert.ok(a.includes(101) || a[0] === 103);
  const bits = C.code128Bits('A', { quiet: 10 });
  assert.equal(bits.length, 10 + 11 * 3 + 13 + 10);
  assert.ok(bits.startsWith('0000000000' + '11010010000'));   // quiet + Start B
  assert.ok(bits.slice(10 + 11, 10 + 22) === '10100011000');  // 'A'
  assert.throws(() => C.code128Bits('Việt'), /ASCII/);
  assert.throws(() => C.code128Bits(''), /rỗng/);
  const svg = C.code128Svg('XN-001', { label: true });
  assert.match(svg, /^<svg[^>]+>.*<\/svg>$/s);
  assert.match(svg, /XN-001/);
});

// ---------- Code 128: đọc ảnh ----------
const SAMPLES = ['XN-20261221-000045', 'A', 'abc123', '8934567890123', '12345678', '1234567', 'Hello, World!', 'MAU/PK001/0007', '~tilde{}|', 'x'.repeat(30), '0123456789'.repeat(3), 'ab\u0001cd', '00', 'BN-000123'];
for (const text of SAMPLES) {
  test(`QR: Code 128 đọc "${JSON.stringify(text).slice(0, 30)}"`, () => {
    const r = dec(B.render(C.code128Bits(text), { module: 2, height: 70, seed: 3 }));
    stat('Code 128 ảnh sạch', r?.text === text);
    assert.deepEqual(r && { text: r.text, format: r.format }, { text, format: 'code_128' });
  });
}
test('QR: Code 128 GS1-128 (FNC1) -> tiền tố ]C1 và ký tự GS', () => {
  const text = '0104006381333931' + '17261231' + '\u001d' + '10AB12';
  const r = dec(B.render(C.code128Bits(text, { gs1: true }), { module: 2, height: 60 }));
  assert.equal(r?.text, ']C1' + text);
  const g = G.parseGs1(r.text);
  assert.equal(g.gtin, '04006381333931'); assert.equal(g.expiry, '2026-12-31'); assert.equal(g.batch, 'AB12');
});
for (const [name, o] of Object.entries({
  'xoay 180° (đảo chiều)': { rotate: 180 }, 'xoay 90° (mã dọc)': { rotate: 90 }, 'xoay 270°': { rotate: 270 }, 'xoay 12°': { rotate: 12 }, 'xoay -25°': { rotate: -25 }, 'xoay 40°': { rotate: 40 },
  'nhiễu Gauss σ=18': { noise: 18 }, 'muối-tiêu 2%': { sp: 0.02 }, 'mờ (hộp 3 px, ô 3 px)': { module: 3, blur: 1 }, 'tương phản thấp': { lo: 100, hi: 165, noise: 4 }, 'lệch sáng ±60': { grad: 60 }, '3 px/mô-đun': { module: 3 }, '5 px/mô-đun': { module: 5 }, 'phối cảnh nhẹ': { persp: 0.05, tilt: 40 },
})) {
  for (const seed of [1, 2]) {
    test(`QR: Code 128 ${name} (#${seed})`, () => {
      const text = 'XN-20261221-000045';
      const r = dec(B.render(C.code128Bits(text), { module: 2, height: 80, seed, ...o }));
      stat('Code 128 xoay/nhiễu/mờ/tương phản', r?.text === text);
      assert.equal(r?.text, text);
    });
  }
}

// ---------- EAN / UPC ----------
const EAN13 = ['4006381333931', '5901234123457', '9780201379624', '8934563138165', '0012345678905', '2000000000008', '9999999999994'];
for (const code of EAN13) {
  test(`QR: EAN-13 ${code}`, () => {
    assert.equal(B.check(code.slice(0, 12)), Number(code[12]), 'dữ liệu kiểm thử phải có chữ số kiểm tra đúng');
    const r = dec(B.render(B.ean13Bits(code), { module: 2, height: 80, seed: 5 }));
    const want = code[0] === '0' ? { text: code.slice(1), format: 'upc_a' } : { text: code, format: 'ean_13' };
    stat('EAN-13/EAN-8/UPC-A ảnh sạch', r && r.text === want.text && r.format === want.format);
    assert.deepEqual(r && { text: r.text, format: r.format }, want);
  });
}
test('QR: UPC-A và EAN-13 bắt đầu bằng 0: theo formats yêu cầu', () => {
  const img = B.render(B.upcABits('036000291452'), { module: 2, height: 80 });
  assert.deepEqual(dec(img, ['upc_a']), { text: '036000291452', format: 'upc_a' });
  assert.deepEqual(dec(img, ['ean_13']), { text: '0036000291452', format: 'ean_13' });
  assert.deepEqual(dec(img, ['ean_13', 'upc_a']), { text: '036000291452', format: 'upc_a' });
  assert.equal(dec(img, ['ean_8']), null);
});
for (const code of ['96385074', '73513537', '12345670', '40170725']) {
  test(`QR: EAN-8 ${code}`, () => {
    assert.equal(B.check(code.slice(0, 7)), Number(code[7]));
    const r = dec(B.render(B.ean8Bits(code), { module: 3, height: 80, seed: 2 }));
    stat('EAN-13/EAN-8/UPC-A ảnh sạch', r?.text === code && r.format === 'ean_8');
    assert.deepEqual(r && { text: r.text, format: r.format }, { text: code, format: 'ean_8' });
  });
}
for (const [name, o] of Object.entries({ 'xoay 180°': { rotate: 180 }, 'xoay 90°': { rotate: 90 }, 'xoay 15°': { rotate: 15 }, 'nhiễu σ=15': { noise: 15 }, 'mờ (hộp 3 px, ô 3 px)': { module: 3, blur: 1 }, 'muối-tiêu 1.5%': { sp: 0.015 }, 'lệch sáng': { grad: 50 }, 'tương phản thấp': { lo: 90, hi: 170 } })) {
  test(`QR: EAN-13 ${name}`, () => {
    const code = '8934563138165', r = dec(B.render(B.ean13Bits(code), { module: 2, height: 80, seed: 4, ...o }));
    stat('EAN-13 xoay/nhiễu/mờ', r?.text === code);
    assert.equal(r?.text, code);
  });
}

// ---------- Phản ví dụ ----------
test('QR: mã vạch sai chữ số kiểm tra / hỏng / không phải mã vạch -> null; formats lọc', () => {
  assert.equal(dec(B.render(B.ean13Bits('4006381333932'), { module: 2, height: 80 })), null);   // kiểm tra sai
  assert.equal(dec(B.render(B.ean13Bits('4006381333931'), { module: 2, height: 80 }), ['code_128']), null);
  assert.equal(dec(B.render(C.code128Bits('ABC'), { module: 2, height: 80 }), ['ean_13', 'ean_8']), null);
  const bits = C.code128Bits('XN-1'), bad = bits.slice(0, 30) + (bits[30] === '1' ? '0' : '1') + (bits[31] === '1' ? '0' : '1') + bits.slice(32);
  assert.equal(dec(B.render(bad, { module: 2, height: 80 })), null);
  const blank = { data: new Uint8ClampedArray(200 * 200 * 4).fill(255), width: 200, height: 200 };
  assert.equal(dec(blank), null);
  const r = E.rng(9), noise = new Uint8ClampedArray(300 * 300 * 4);
  for (let i = 0; i < noise.length; i += 4) { noise[i] = noise[i + 1] = noise[i + 2] = r() * 255; noise[i + 3] = 255; }
  assert.equal(dec({ data: noise, width: 300, height: 300 }), null);
  assert.equal(dec(E.render(E.encode('QR không phải mã vạch'), { scale: 3 })), null);   // mã QR không được đọc nhầm thành mã vạch
  assert.equal(dec({ data: new Uint8ClampedArray(4), width: 1, height: 1 }), null);
});

// ---------- gs1.js ----------
test('QR: gs1.js chữ số kiểm tra GTIN', () => {
  assert.equal(G.gtinOk('4006381333931'), true);
  assert.equal(G.gtinOk('4006381333932'), false);
  assert.equal(G.gtinOk('96385074'), true);
  assert.equal(G.gtinOk('036000291452'), true);
  assert.equal(G.gtinOk('04006381333931'), true);
  assert.equal(G.gtinOk('12'), false);
  assert.equal(G.gtinOk(''), false);
  assert.equal(G.gtinOk(null), false);
  assert.equal(G.toGtin14('4006381333931'), '04006381333931');
  assert.equal(G.toGtin14('4006381333932'), null);
});
const gt = '04006381333931';
test('QR: gs1.js EAN-13/EAN-8/UPC-A thuần số', () => {
  const g = G.parseGs1('4006381333931');
  assert.deepEqual({ k: g.kind, gtin: g.gtin, e: g.expiry, b: g.batch }, { k: 'ean', gtin: '04006381333931', e: null, b: null });
  assert.equal(G.parseGs1('96385074').gtin, '00000096385074');
  assert.equal(G.parseGs1('036000291452').gtin, '00036000291452');
  assert.equal(G.parseGs1('4006381333932'), null);   // sai kiểm tra
  assert.equal(G.parseGs1(''), null);
  assert.equal(G.parseGs1(null), null);
  assert.equal(G.parseGs1('abc'), null);
});
test('QR: gs1.js GS1 DataMatrix/GS1-128 các dạng', () => {
  const body = '01' + gt + '17261231' + '10AB12' + '\u001d' + '21XYZ99';
  const want = { gtin: gt, expiry: '2026-12-31', batch: 'AB12' };
  for (const [name, s] of [['không tiền tố', '01' + gt + '17261231' + '10AB12' + '\u001d' + '21XYZ99'], [']d2', ']d2' + body], [']C1', ']C1' + body], ['GS đầu', '\u001d' + body], ['có ngoặc', '(01)' + gt + '(17)261231(10)AB12(21)XYZ99']]) {
    const g = G.parseGs1(s);
    assert.ok(g, name);
    assert.deepEqual({ gtin: g.gtin, expiry: g.expiry, batch: g.batch }, want, name);
    assert.equal(g.kind, 'gs1');
    assert.equal(g.serial, 'XYZ99', name);
  }
  // lô nằm cuối chuỗi, không có GS; hạn đứng sau lô
  const g2 = G.parseGs1('01' + gt + '10LOT7' + '\u001d' + '17270630');
  assert.equal(g2.batch, 'LOT7'); assert.equal(g2.expiry, '2027-06-30');
});
test('QR: gs1.js ngày hết hạn: DD=00 là cuối tháng, ngày/tháng sai -> null, thế kỷ', () => {
  const d = (s) => G.parseGs1('01' + gt + '17' + s)?.expiry;
  assert.equal(d('260200'), '2026-02-28');
  assert.equal(d('280200'), '2028-02-29');
  assert.equal(d('261200'), '2026-12-31');
  assert.equal(d('260230'), null);
  assert.equal(d('261301'), null);
  assert.equal(d('260431'), null);
  assert.equal(d('260430'), '2026-04-30');
  assert.equal(d('990101'), '1999-01-01');
});
test('QR: gs1.js AI lạ dừng giữ phần đã đọc, số lô không có hạn, chỉ lô', () => {
  const g = G.parseGs1('01' + gt + '17261231' + '99ZZZ');   // AI 99 độ dài thay đổi: vẫn đọc được
  assert.equal(g.gtin, gt); assert.equal(g.expiry, '2026-12-31'); assert.equal(g.ais['99'], 'ZZZ');
  const g3 = G.parseGs1('(10)LOT1(17)261231');
  assert.equal(g3.gtin, null); assert.equal(g3.batch, 'LOT1');
  assert.equal(G.parseGs1('01' + '04006381333932'), null);   // GTIN sai kiểm tra và không có thông tin khác
  assert.equal(G.parseGs1('hello world'), null);
});

test.after(() => {
  console.log('\nMã vạch 1D — tỉ lệ theo nhóm:');
  for (const r of rows) console.log(`  ${String(r.ok).padStart(3)}/${String(r.n).padEnd(3)} ${(100 * r.ok / r.n).toFixed(0).padStart(3)}%  ${r.group}`);
});
