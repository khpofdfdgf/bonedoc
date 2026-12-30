// Test hợp đồng Uploader + trang img_library (không cần trình duyệt/backend): URL, client_key, loại tệp, cảnh báo bệnh nhân.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const imp = (rel) => import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', rel)).href);

test('Uploader mặc định giữ nguyên endpoint đối tác', async () => {
  const U = await imp('pages/imaging-library/upload-config.js');
  const u = U.uploaderUrls({ orderId: 7 });
  assert.equal(u.init, '/api/imaging/ptl/orders/7/files');
  assert.equal(u.part(9, 2), '/api/imaging/ptl/files/9/parts/2');
  assert.equal(u.complete(9), '/api/imaging/ptl/files/9/complete');
  assert.deepEqual(U.initBody({ name: 'a.dcm', size: 10, kind: 'dicom' }), { name: 'a.dcm', size: 10, kind: 'dicom' });
});

test('Uploader đổi init/part/complete URL và client_key cho thư viện', async () => {
  const U = await imp('pages/imaging-library/upload-config.js');
  const lib = U.libraryUrls(12);
  const u = U.uploaderUrls({ orderId: 12, initUrl: lib.init, partUrl: lib.part, completeUrl: lib.complete });
  assert.equal(u.init, '/api/imaging-local/studies/12/files');
  assert.equal(u.part(5, 0), '/api/imaging-local/files/5/parts/0');
  assert.equal(u.complete(5), '/api/imaging-local/files/5/complete');
  const prefixed = U.uploaderUrls({ orderId: 12, partUrl: '/api/x/files', completeUrl: '/api/x/files' });
  assert.equal(prefixed.part(5, 1), '/api/x/files/5/parts/1');
  assert.equal(prefixed.complete(5), '/api/x/files/5/complete');
  const key = U.libraryClientKey(12)({ name: 'a.dcm', path: 'CT/a.dcm', size: 3, file: { lastModified: 4 } });
  assert.equal(key, '12:CT/a.dcm:3:4');
  assert.deepEqual(U.initBody({ name: 'a.dcm', size: 3, kind: 'dicom' }, key), { name: 'a.dcm', size: 3, kind: 'dicom', client_key: '12:CT/a.dcm:3:4' });
  assert.deepEqual(U.initBody({ name: 'a.dcm', size: 3, kind: 'dicom' }, () => ''), { name: 'a.dcm', size: 3, kind: 'dicom' });
});

test('Uploader tắt PDF và chỉ nhận .dcm/.jpg/.jpeg/.png khi được cấu hình', async () => {
  const U = await imp('pages/imaging-library/upload-config.js');
  assert.equal(U.kindOf('report.pdf'), 'report_pdf');
  assert.equal(U.kindOf('report.pdf', { allowPdf: false }), 'pdf');
  assert.equal(U.kindOf('x.JPG'), 'image');
  assert.equal(U.kindOf('x.dcm'), 'dicom');
  assert.equal(U.accepts('x.dcm', U.LIBRARY_ACCEPT), true);
  assert.equal(U.accepts('x.jpeg', U.LIBRARY_ACCEPT), true);
  assert.equal(U.accepts('x.pdf', U.LIBRARY_ACCEPT), false);
  assert.equal(U.accepts('x.gif', U.LIBRARY_ACCEPT), false);
  assert.equal(U.accepts('x.pdf'), true);
});

test('Hợp đồng img_library: cảnh báo mismatch/unknown, không tự đổi bệnh nhân', async () => {
  const C = await imp('pages/imaging-library/contract.js');
  const M = await imp('pages/imaging-library/mock.js');
  assert.equal(C.A, '/api/imaging-local');
  const warnings = C.studyWarnings(M.studyDetail);
  assert.deepEqual(warnings.map((w) => w.notice.key).sort(), ['mismatch', 'unknown']);
  assert.match(C.matchNotice(M.studyDetail.files[1]).message, /Không tự đổi bệnh nhân/);
  assert.match(C.matchNotice(M.studyDetail.files[2]).message, /thiếu tên\/ngày sinh/);
  assert.equal(C.matchNotice(M.studyDetail.files[0]), null);
  assert.deepEqual(C.studyBody(1, { modality: 'CT', body_part: ' Ngực ', study_date: '2026-12-28', note: '' }), { patient_id: 1, modality: 'CT', body_part: 'Ngực', study_date: '2026-12-28' });
});

test('URL study/series/download chỉ chứa ID, không PII', async () => {
  const U = await imp('pages/imaging-library/upload-config.js');
  const M = await imp('pages/imaging-library/mock.js');
  const lib = U.libraryUrls(12);
  for (const url of [lib.init, lib.part(102, 0), lib.complete(102), ...M.series.series.flatMap((x) => x.files.map((f) => f.url))]) {
    assert.doesNotMatch(url, /Nguyễn|Trần|An|Bình|1980|1992|patient_name|full_name/i);
    assert.match(url, /^\/api\/imaging-local\//);
  }
});