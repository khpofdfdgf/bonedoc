// Nhận diện thiết bị từ User-Agent (nhãn hiển thị, họ thiết bị để so "thiết bị lạ") và che IP để hiển thị.
// Thuần hàm: không CSDL, không mạng. Dùng chung cho nhân viên (core/sessions.js) và quản trị nền tảng (core/platform-sessions.js).
const { ipBucket } = require('./ipbucket');

// App Windows / Android của Bonedoc gắn "BonedocApp/<bản>" vào User-Agent (packaging/windows, packaging/android).
function describeUa(ua) {
  const s = String(ua || '').slice(0, 300);
  if (!s) return { label: 'Thiết bị không rõ', family: 'unknown', app: null };
  if (/BonedocApp\//.test(s)) {
    const os = /Android/i.test(s) ? 'Android' : /Windows/i.test(s) ? 'Windows' : '';
    return { label: os ? `App ${os}` : 'App Bonedoc', family: `app|${os || '?'}`, app: os || 'other' };
  }
  const os = /Windows/i.test(s) ? 'Windows' : /Android/i.test(s) ? 'Android' : /iPhone/i.test(s) ? 'iPhone' : /iPad/i.test(s) ? 'iPad'
    : /Mac OS X|Macintosh/i.test(s) ? 'macOS' : /CrOS/i.test(s) ? 'ChromeOS' : /Linux|X11/i.test(s) ? 'Linux' : '';
  const browser = /Edg(e|A|iOS)?\//.test(s) ? 'Edge' : /OPR\/|Opera/.test(s) ? 'Opera' : /SamsungBrowser/.test(s) ? 'Samsung Internet'
    : /Firefox\/|FxiOS/.test(s) ? 'Firefox' : /Chrome\/|CriOS/.test(s) ? 'Chrome' : /Safari\//.test(s) ? 'Safari' : /node|curl|undici|fetch/i.test(s) ? 'Công cụ' : '';
  if (!browser && !os) return { label: 'Thiết bị không rõ', family: 'unknown', app: null };
  return { label: `${browser || 'Trình duyệt'}${os ? ' trên ' + os : ''}`, family: `${browser || '?'}|${os || '?'}`, app: null };
}

// Che IP để hiển thị: IPv4 giữ 2 nhóm đầu (113.161.*.*), IPv6 giữ 2 nhóm đầu. Không đủ chi tiết để định vị chính xác.
function maskIp(ip) {
  const b = ipBucket(ip);
  if (!b) return 'không rõ';
  if (b.includes(':')) return b.split(':').slice(0, 2).join(':') + ':*';
  return b.split('.').slice(0, 2).join('.') + '.*.*';
}
// Dải mạng thô để nhận ra "cùng thiết bị": IPv4 /24 (3 nhóm đầu), IPv6 /48 (3 nhóm đầu). Đổi IP trong cùng dải không báo thiết bị lạ.
function netOf(ip) {
  const b = ipBucket(ip);
  if (!b) return '?';
  return b.includes(':') ? b.split(':').slice(0, 3).join(':') : b.split('.').slice(0, 3).join('.');
}
// Giờ Việt Nam dạng "14:32 24/12/2026" (mẫu thư chỉ nhận số, dấu : / và khoảng trắng ở {time}).
function vnTime(d = new Date()) {
  const t = new Date(d.getTime() + 7 * 3600e3), p = (n) => String(n).padStart(2, '0');
  return `${p(t.getUTCHours())}:${p(t.getUTCMinutes())} ${p(t.getUTCDate())}/${p(t.getUTCMonth() + 1)}/${t.getUTCFullYear()}`;
}
const NEW_DEVICE_DAYS = 90;

module.exports = { describeUa, maskIp, netOf, vnTime, NEW_DEVICE_DAYS };
