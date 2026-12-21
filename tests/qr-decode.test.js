// QR: bộ giải mã mã QR thuần JS (web/src/ui/scan/qr/). Ảnh sinh tự động bằng tests/fixtures/qr-encode.js (chỉ cho kiểm thử).
//   node --test --no-warnings tests/qr-decode.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const E = require('./fixtures/qr-encode');
const T = require('../web/src/ui/scan/qr/tables.js');
const core = require('../core/qr');

let decodeQR;
const SRC = (f) => pathToFileURL(path.join(__dirname, '..', 'web', 'src', 'ui', 'scan', 'qr', f)).href;
test.before(async () => { ({ decodeQR } = await import(SRC('decode.js'))); });

// Nội dung thật của app (brief Đợt 4): mã lịch hẹn, QR bệnh nhân, liên kết app, URL nhận hồ sơ, QR CCCD
const REAL = {
  appt: 'APPT:PK001:20261221-0007',
  patient: 'PT:PK001:BN-000123',
  palink: 'PALINK:7KQ2-M9XD',
  claim: 'https://phongkham.example.vn/app#link_claim?c=7KQ2M9XDV4RT8WPA',
  cccd: '079090012345|123456789|Nguyễn Thị Thanh Hương|15031990|Nữ|Số 12 Đường Lê Lợi, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh|20122021',
  sample: 'XN-20261221-000045',
};
const rows = [];   // báo cáo tỉ lệ theo nhóm
const stat = (group, ok) => { let g = rows.find((r) => r.group === group); if (!g) rows.push(g = { group, ok: 0, n: 0 }); g.n++; if (ok) g.ok++; };
const same = (r, text) => r && r.text === text;
const lorem = (n, seed = 1) => { const r = E.rng(seed); let s = ''; const cs = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_/:.? '; while (s.length < n) s += cs[Math.floor(r() * cs.length)]; return s; };

// ---------- A. Lưới sạch (không qua ảnh) và ảnh sạch ----------
// Số byte dữ liệu theo bảng chuẩn (nguồn độc lập: thonky.com/qr-code-tutorial/error-correction-table), mỗi dòng: phiên bản -> L, M, Q, H
const DATA_CW = [[19, 16, 13, 9], [34, 28, 22, 16], [55, 44, 34, 26], [80, 64, 48, 36], [108, 86, 62, 46], [136, 108, 76, 60], [156, 124, 88, 66], [194, 154, 110, 86], [232, 182, 132, 100], [274, 216, 154, 122],
  [324, 254, 180, 140], [370, 290, 206, 158], [428, 334, 244, 180], [461, 365, 261, 197], [523, 415, 295, 223], [589, 453, 325, 253], [647, 507, 367, 283], [721, 563, 397, 313], [795, 627, 445, 341], [861, 669, 485, 385],
  [932, 714, 512, 406], [1006, 782, 568, 442], [1094, 860, 614, 464], [1174, 914, 664, 514], [1276, 1000, 718, 538], [1370, 1062, 754, 596], [1468, 1128, 808, 628], [1531, 1193, 871, 661], [1631, 1267, 911, 701], [1735, 1373, 985, 745],
  [1843, 1455, 1033, 793], [1955, 1541, 1115, 845], [2071, 1631, 1171, 901], [2191, 1725, 1231, 961], [2306, 1812, 1286, 986], [2434, 1914, 1354, 1054], [2566, 1992, 1426, 1096], [2702, 2102, 1502, 1142], [2812, 2216, 1582, 1222], [2956, 2334, 1666, 1276]];
test('QR: bảng thông số khớp dung lượng chuẩn (40 phiên bản x 4 mức)', () => {
  DATA_CW.forEach((row, i) => 'LMQH'.split('').forEach((ec, k) => assert.equal(T.dataCodewords(i + 1, ec), row[k], 'v' + (i + 1) + '-' + ec)));
});
for (const [name, text] of Object.entries(REAL)) {
  test(`QR: nội dung app "${name}" (core/qr.js, ảnh sạch)`, () => {
    const m = core.matrix(text);
    const r = decodeQR(E.render(m, { scale: 4 }));
    stat('nội dung app (bộ tạo core/qr.js)', same(r, text));
    assert.equal(r?.text, text);
    assert.equal(r.ecLevel, 'M');
  });
}
for (const len of [1, 10, 17, 30, 60, 90, 120, 150, 180, 213]) {
  test(`QR: core/qr.js ${len} byte (phiên bản 1-10, mức M)`, () => {
    const text = lorem(len, len);
    const r = decodeQR(E.render(core.matrix(text), { scale: 3 }));
    stat('core/qr.js phiên bản 1-10', same(r, text));
    assert.equal(r?.text, text);
  });
}

const VERS = [1, 2, 3, 5, 6, 7, 8, 10, 14, 18, 22, 27, 32, 36, 40];
for (const v of VERS) for (const ec of 'LMQH') {
  if (v % 2 === 0 && ec === 'Q' && v !== 40) continue;   // bớt ca trùng ý nghĩa để kiểm thử không quá lâu
  test(`QR: phiên bản ${v} mức ${ec}, ảnh sạch`, () => {
    const cap = T.dataCodewords(v, ec), text = lorem(Math.max(1, Math.floor(cap * 0.6) - 3), v * 7);
    const m = E.encode(text, { ec, version: v });
    assert.equal(E.versionOf(m), v);
    const r = decodeQR(E.render(m, { scale: v > 20 ? 3 : 4 }));
    stat('phiên bản 1-40 × mức L/M/Q/H', same(r, text));
    assert.equal(r?.text, text);
    assert.equal(r.version, v);
    assert.equal(r.ecLevel, ec);
  });
}

for (let mask = 0; mask < 8; mask++) {
  test(`QR: mặt nạ ${mask}`, () => {
    const text = 'Mặt nạ ' + mask;
    const r = decodeQR(E.render(E.encode(text, { ec: 'Q', version: 4, mask }), { scale: 4 }));
    stat('mặt nạ 0-7', same(r, text));
    assert.equal(r?.text, text);
  });
}

// ---------- B. Chế độ dữ liệu ----------
const MODES = {
  'số': ['0123456789012345678901234567890', [{ mode: 'num', text: '0123456789012345678901234567890' }]],
  'số (2 chữ số cuối)': ['12345678', [{ mode: 'num', text: '12345678' }]],
  'chữ-số': ['HELLO WORLD $%*+-./:', [{ mode: 'alnum', text: 'HELLO WORLD $%*+-./:' }]],
  'byte UTF-8 tiếng Việt': ['Nguyễn Văn Ân - Đường Lê Lợi ẩ ỹ ợ', [{ mode: 'byte', text: 'Nguyễn Văn Ân - Đường Lê Lợi ẩ ỹ ợ' }]],
  'ECI UTF-8': ['Trần Thị Bích', [{ eci: 26 }, { mode: 'byte', text: 'Trần Thị Bích' }]],
  'ECI ISO-8859-1': ['café déjà', [{ eci: 3 }, { mode: 'byte', bytes: [...Buffer.from('café déjà', 'latin1')] }]],
  'ECI UTF-8 (số ECI 2 byte)': ['xin chào', [{ eci: 899 }, { mode: 'byte', text: 'xin chào' }]],
  'hỗn hợp số + chữ-số + byte': ['ID 12345 ABC xyz ơ', [{ mode: 'alnum', text: 'ID ' }, { mode: 'num', text: '12345' }, { mode: 'alnum', text: ' ABC' }, { mode: 'byte', text: ' xyz ơ' }]],
  'GS1 (FNC1) có ký tự GS': [']Q3' + '010893456789012317261231' + '\u001d' + '10AB12', [{ fnc1: true }, { mode: 'alnum', text: '010893456789012317261231%10AB12' }]],
  'byte 2000 ký tự': [lorem(2000, 5), null],
};
for (const [name, [expect, segs]] of Object.entries(MODES)) {
  test(`QR: chế độ ${name}`, () => {
    const ec = name.includes('2000') ? 'L' : 'M';
    const m = segs ? E.encode(segs, { ec }) : E.encode(expect, { ec });
    const r = decodeQR(E.render(m, { scale: name.includes('2000') ? 3 : 4 }));
    stat('chế độ dữ liệu (số/chữ-số/byte/ECI/FNC1)', same(r, expect));
    assert.equal(r?.text, expect);
    assert.ok(r.bytes instanceof Uint8Array && r.bytes.length > 0);
  });
}

// ---------- C. Hình học: xoay, phối cảnh, kích thước ô ----------
for (const rot of [0, 90, 180, 270, 15, -15, 30, 45, 60, 135, 200, -75]) {
  test(`QR: xoay ${rot}°`, () => {
    const text = REAL.palink + '/' + rot;
    const r = decodeQR(E.render(E.encode(text, { ec: 'M' }), { scale: 5, rotate: rot, seed: rot + 100 }));
    stat('xoay (12 góc)', same(r, text));
    assert.equal(r?.text, text);
  });
}
for (const [persp, tilt] of [[0.04, 0], [0.08, 30], [0.1, 90], [0.12, 200], [0.15, 300]]) {
  test(`QR: phối cảnh ${persp} hướng ${tilt}° (phiên bản 5)`, () => {
    const text = REAL.claim;
    const r = decodeQR(E.render(E.encode(text, { ec: 'M' }), { scale: 6, persp, tilt, seed: 7 }));
    stat('phối cảnh nhẹ', same(r, text));
    assert.equal(r?.text, text);
  });
}
test('QR: phối cảnh + xoay + phiên bản 14', () => {
  const text = lorem(250, 3), m = E.encode(text, { ec: 'M' });
  const r = decodeQR(E.render(m, { scale: 5, persp: 0.06, tilt: 45, rotate: 20, seed: 9 }));
  stat('phối cảnh nhẹ', same(r, text));
  assert.equal(r?.text, text);
});
for (const scale of [2, 3, 5, 8, 12]) {
  test(`QR: ${scale} px mỗi ô`, () => {
    const text = REAL.appt, r = decodeQR(E.render(E.encode(text, { ec: 'Q' }), { scale, seed: scale }));
    stat('kích thước ô 2-12 px', same(r, text));
    assert.equal(r?.text, text);
  });
}

// ---------- D. Chất lượng ảnh ----------
const DEG = {
  'nhiễu Gauss σ=25': { noise: 25 },
  'nhiễu muối-tiêu 2%': { sp: 0.02 },
  'mờ bán kính 1': { blur: 1 },
  'tương phản thấp (90-160)': { lo: 90, hi: 160, noise: 6 },
  'lệch sáng ngang ±70': { grad: 70 },
  'không viền trắng (quiet 1 ô)': { quiet: 1 },
  'nhiễu + mờ + xoay 20°': { noise: 15, blur: 1, rotate: 20 },
};
for (const [name, o] of Object.entries(DEG)) {
  for (const seed of [1, 2]) {
    test(`QR: ${name} (#${seed})`, () => {
      const text = REAL.cccd.slice(0, 80), r = decodeQR(E.render(E.encode(text, { ec: 'M' }), { scale: 4, seed, ...o }));
      stat('chất lượng ảnh (nhiễu, mờ, tương phản, lệch sáng)', same(r, text));
      assert.equal(r?.text, text);
    });
  }
}
for (const [n, ec] of [[20, 'M'], [40, 'Q'], [60, 'H'], [8, 'L']]) {
  test(`QR: sửa lỗi Reed-Solomon, hỏng ${n} ô dữ liệu, mức ${ec}`, () => {
    const text = lorem(40, n), m = E.encode(text, { ec, version: 6 });
    const bad = E.damage(m, n, n);
    const r = decodeQR(E.render(bad, { scale: 4 }));
    stat('sửa lỗi Reed-Solomon (ô bị hỏng rải rác)', same(r, text));
    assert.equal(r?.text, text);
  });
}

// ---------- E. Phản ví dụ ----------
test('QR: ảnh trống, nhiễu, sọc, mã hỏng quá nặng -> null (không đọc nhầm)', () => {
  const blank = { data: new Uint8ClampedArray(300 * 300 * 4).fill(255), width: 300, height: 300 };
  assert.equal(decodeQR(blank), null);
  const r = E.rng(5), noise = new Uint8ClampedArray(300 * 300 * 4);
  for (let i = 0; i < noise.length; i += 4) { noise[i] = noise[i + 1] = noise[i + 2] = r() * 255; noise[i + 3] = 255; }
  assert.equal(decodeQR({ data: noise, width: 300, height: 300 }), null);
  const stripes = new Uint8ClampedArray(300 * 300 * 4);
  for (let y = 0; y < 300; y++) for (let x = 0; x < 300; x++) { const o = (y * 300 + x) * 4; stripes[o] = stripes[o + 1] = stripes[o + 2] = (Math.floor(x / 7) % 2) * 255; stripes[o + 3] = 255; }
  assert.equal(decodeQR({ data: stripes, width: 300, height: 300 }), null);
  const m = E.encode('không đọc được', { ec: 'L', version: 3 });
  assert.equal(decodeQR(E.render(E.damage(m, 150, 3), { scale: 4 })), null);
  assert.equal(decodeQR({ data: new Uint8ClampedArray(16), width: 2, height: 2 }), null);
});

test('QR: ảnh xám 1 kênh (width*height byte) cũng đọc được', () => {
  const img = E.render(E.encode('xám', { ec: 'M' }), { scale: 4 }), g = new Uint8Array(img.width * img.height);
  for (let i = 0; i < g.length; i++) g[i] = img.data[i * 4];
  assert.equal(decodeQR({ data: g, width: img.width, height: img.height })?.text, 'xám');
});

test('QR: mã QR nằm lệch, kèm nội dung khác trong ảnh (chữ, khung)', () => {
  const m = E.encode(REAL.appt, { ec: 'M' }), img = E.render(m, { scale: 4, margin: 120, seed: 4 });
  // vẽ khung đen dày + sọc ngoài vùng mã
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    const edge = x < 12 || y < 12 || x > img.width - 13 || y > img.height - 13, band = y > 20 && y < 30 && x % 6 < 3;
    if (edge || band) { const o = (y * img.width + x) * 4; img.data[o] = img.data[o + 1] = img.data[o + 2] = 30; }
  }
  assert.equal(decodeQR(img)?.text, REAL.appt);
});

// ---------- F. Tỉ lệ trên tập khó (nhiều hạt giống) ----------
test('QR: tỉ lệ giải mã trên tập khó (xoay ngẫu nhiên + phối cảnh + nhiễu + mờ, 40 ảnh) ≥ 85%', () => {
  const r = E.rng(2026); let ok = 0; const N = 40;
  for (let i = 0; i < N; i++) {
    const v = [1, 2, 4, 6, 8, 10][i % 6], ec = 'LMQH'[i % 4], text = lorem(Math.max(2, Math.floor(T.dataCodewords(v, ec) * 0.5)), i + 11);
    const img = E.render(E.encode(text, { ec, version: v }), {
      scale: 3 + Math.floor(r() * 4), rotate: r() * 360, persp: r() * 0.08, tilt: r() * 360, noise: r() * 20, blur: r() < 0.3 ? 1 : 0, seed: i + 1,
      lo: 20 + r() * 40, hi: 190 + r() * 60,
    });
    if (decodeQR(img)?.text === text) ok++;
  }
  rows.push({ group: 'tập khó ngẫu nhiên (xoay, phối cảnh, nhiễu, mờ)', ok, n: N });
  assert.ok(ok / N >= 0.85, `chỉ đọc được ${ok}/${N}`);
});

test.after(() => {
  const all = rows.reduce((a, r) => ({ ok: a.ok + r.ok, n: a.n + r.n }), { ok: 0, n: 0 });
  console.log('\nQR giải mã — tỉ lệ theo nhóm:');
  for (const r of rows) console.log(`  ${String(r.ok).padStart(3)}/${String(r.n).padEnd(3)} ${(100 * r.ok / r.n).toFixed(0).padStart(3)}%  ${r.group}`);
  console.log(`  ${all.ok}/${all.n} tổng (${(100 * all.ok / all.n).toFixed(1)}%)`);
});
