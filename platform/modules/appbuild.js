// Mô-đun nền tảng "appbuild": cho app Windows / Android biết bản giao diện máy chủ đang phục vụ.
//   GET /api/platform/public/build -> { web: '<16 ký tự hex>' | null }   (core/webbuild.js)
// App so mã này với web/bundle.json đóng sẵn trong app: bằng nhau thì dùng giao diện trong app, khác thì tải giao diện từ máy chủ.
const { buildId } = require('../../core/webbuild');

function routes(pr, pctx) {
  pr.get('/api/platform/public/build', pr.PUBLIC, () => ({ web: pctx.webDir ? buildId(pctx.webDir) : null }));
}

module.exports = { name: 'appbuild', routes };
