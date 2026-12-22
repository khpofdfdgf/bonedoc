// Khóa giới hạn theo IP: IPv4 giữ nguyên, IPv6 gộp về /64 (một nhà mạng cấp cả dải /64 cho một thuê bao, nên mỗi địa chỉ trong dải
// không được tính là một "IP" riêng), dạng IPv4 nhúng trong IPv6 (::ffff:1.2.3.4) coi là IPv4. Không hợp lệ / trống: trả null.
const net = require('node:net');

function ipBucket(ip) {
  let s = String(ip ?? '').trim().toLowerCase();
  if (!s) return null;
  const z = s.indexOf('%'); if (z >= 0) s = s.slice(0, z);       // zone id (fe80::1%eth0)
  if (s.startsWith('[') && s.endsWith(']')) s = s.slice(1, -1);
  if (net.isIPv4(s)) return s;
  if (!net.isIPv6(s)) return null;
  // Tách phần IPv4 ở đuôi (::ffff:1.2.3.4) thành hai nhóm 16 bit rồi mở rộng '::'
  const tail = s.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (tail) {
    const o = tail[2].split('.').map(Number);
    s = tail[1] + ((o[0] << 8) | o[1]).toString(16) + ':' + ((o[2] << 8) | o[3]).toString(16);
  }
  let g;
  if (s.includes('::')) {
    const [a, b] = s.split('::'), l = a ? a.split(':') : [], r = b ? b.split(':') : [];
    g = [...l, ...Array(Math.max(0, 8 - l.length - r.length)).fill('0'), ...r];
  } else g = s.split(':');
  if (g.length !== 8) return null;
  const h = g.map((x) => parseInt(x, 16));
  if (h.some((x) => !Number.isInteger(x) || x < 0 || x > 0xffff)) return null;
  // ::ffff:a.b.c.d (IPv4-mapped) -> IPv4
  if (h.slice(0, 5).every((x) => x === 0) && h[5] === 0xffff) return `${h[6] >> 8}.${h[6] & 255}.${h[7] >> 8}.${h[7] & 255}`;
  return h.slice(0, 4).map((x) => x.toString(16)).join(':') + '::/64';
}

module.exports = { ipBucket };
