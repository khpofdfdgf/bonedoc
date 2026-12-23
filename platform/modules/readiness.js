// Mô-đun nền tảng "readiness": trang "Cấu hình hệ thống" ở /platform (Đợt 9, nhóm CH) và thông tin công ty.
//   GET /api/platform/readiness   mỗi dòng Đạt (ok) / Thiếu (missing) / Cảnh báo (warn) + cách sửa + tên biến môi trường. KHÔNG trả giá trị bí mật,
//                                 không gọi mạng ra ngoài: chỉ đọc biến môi trường, tệp trong thư mục dữ liệu và trạng thái các cổng trong máy.
//   GET|PUT /api/platform/company thông tin công ty (tên, MST, địa chỉ, SĐT, email, số thông báo website với Bộ Công Thương), chỉ sysadmin, ghi nhật ký nền tảng.
// pctx.services.company = { get() -> { name, tax_code, address, phone, email, ecommerce_notice } }  (giá trị trống = chưa có; thiếu trong CSDL thì lấy khóa pháp lý platform.company_*)
// Bảng: company_info(key, value, updated_at, updated_by) trong platform.db. Xem docs/guide/van-hanh/cau-hinh-he-thong.md.
const fs = require('node:fs');
const path = require('node:path');
const legalFile = require('../../core/legal');

const FIELDS = ['name', 'tax_code', 'address', 'phone', 'email', 'ecommerce_notice'];
const LABELS = { name: 'Tên công ty', tax_code: 'Mã số thuế', address: 'Địa chỉ', phone: 'Số điện thoại', email: 'Email', ecommerce_notice: 'Thông báo website với Bộ Công Thương' };
const EMAIL_RE = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,}$/;
// Điện thoại bàn / di động Việt Nam, hoặc tổng đài 1800 / 1900.
const PHONE_RE = /^(0(2\d{9,10}|[35789]\d{8})|1[89]00\d{4,6})$/;
const DEMO_USER = /^(chu_pk2?|admin_kv[1-3]|bacsi_kv[1-3]|ktv_kv[1-3]|dieuduong_kv[1-3]|quanly_kv[1-3]|ketoan_kv[1-3]|nhansu_kv[1-3]|doitac_(nhathuoc|vanchuyen|cdha)|bsdoc_cdha|bacsi_pk2|tieptan_pk2)$/;

const legalPlatform = () => { try { return legalFile.get().platform || {}; } catch { return {}; } };

// Đếm khóa pháp lý còn chờ luật sư trong docs/legal-keys/*.json (chỉ đếm, không đọc nội dung ra ngoài).
function legalPending(dir) {
  const out = { files: 0, keys: 0, texts: 0 };
  let names = [];
  try { names = fs.readdirSync(dir).filter((f) => f.endsWith('.json')); } catch { return { ...out, unreadable: true }; }
  for (const f of names) {
    let j; try { j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { continue; }
    out.files++;
    const list = Array.isArray(j) ? j : (Array.isArray(j.keys) ? j.keys : []);
    for (const k of list) {
      const s = String(k?.status || '');
      if (/luật sư/i.test(s) && !/không cần luật sư/i.test(s)) out.keys++;
    }
    if (Array.isArray(j.texts_pending_lawyer)) out.texts += j.texts_pending_lawyer.length;
  }
  return out;
}

const row = (key, label, status, detail, fix, env = []) => ({ key, label, status, detail, fix: status === 'ok' ? '' : fix, env });
const isHex64 = (s) => /^[0-9a-fA-F]{64}$/.test(String(s || ''));
const httpsOrigin = (u) => /^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?\/?$/.test(String(u || '').trim());
const httpOrigin = (u) => /^http:\/\/[A-Za-z0-9.-]+(:\d{1,5})?\/?$/.test(String(u || '').trim());

// Tính mọi dòng. env: biến môi trường (truyền giả khi kiểm thử); deps: { keySource, sms, email, company, dataDir, legalDir, demoUsers() -> số tài khoản mẫu,
//   keyRecovery: { status() -> { has, matches, created_at } } (không có thì bỏ dòng mã khôi phục) }.
function evaluate(env, deps) {
  const rows = [];
  const prod = env.NODE_ENV === 'production';
  rows.push(prod
    ? row('node_env', 'Chạy thật (NODE_ENV=production)', 'ok', 'Đang chạy chế độ thật: cookie Secure, HSTS, bắt buộc 2FA.')
    : row('node_env', 'Chạy thật (NODE_ENV=production)', 'missing', 'Máy chủ đang chạy chế độ thử: chưa bật cookie Secure, HSTS và bắt buộc 2FA.',
      'Đặt NODE_ENV=production trong tệp môi trường rồi khởi động lại.', ['NODE_ENV']));

  const https = env.HTTPS === '1' || env.HTTPS === 'true' || httpsOrigin(env.PUBLIC_URL);
  rows.push(https
    ? row('https', 'HTTPS', 'ok', 'Có khai báo chạy sau HTTPS.')
    : row('https', 'HTTPS', prod ? 'missing' : 'warn', 'Chưa khai báo chạy sau HTTPS. Không mở cổng Node trực tiếp ra Internet.',
      'Đặt máy chủ sau Caddy hoặc nginx có chứng chỉ HTTPS (mẫu ở thư mục deploy/), rồi đặt HTTPS=1.', ['HTTPS']));
  rows.push(env.TRUST_PROXY === '1'
    ? row('trust_proxy', 'Proxy tin cậy (TRUST_PROXY)', 'ok', 'Máy chủ lấy IP thật từ proxy.')
    : row('trust_proxy', 'Proxy tin cậy (TRUST_PROXY)', https ? 'warn' : 'ok',
      https ? 'Chạy sau HTTPS nhưng chưa đặt TRUST_PROXY=1: mọi người dùng chung IP của proxy nên giới hạn thử sai theo IP khóa lẫn nhau.' : 'Không dùng proxy.',
      'Nếu có đúng MỘT lớp proxy tin cậy, đặt TRUST_PROXY=1 và cấu hình proxy chỉ gửi một X-Forwarded-For.', ['TRUST_PROXY']));

  // Khóa chủ: không trả đường dẫn hay giá trị, chỉ nói nguồn thuộc loại nào.
  let src = null; try { src = deps.keySource(); } catch { src = null; }
  if (src === 'CLINIC_KEY') rows.push(row('key_source', 'Khóa chủ', 'ok', 'Khóa lấy từ biến môi trường CLINIC_KEY. Nhớ lưu một bản ở nơi riêng, tách khỏi máy chủ.', '', ['CLINIC_KEY']));
  else if (src) {
    const custom = !!env.CLINIC_KEY_FILE;
    const inData = custom && deps.dataDir && path.resolve(src).toLowerCase().startsWith(path.resolve(deps.dataDir).toLowerCase() + path.sep);
    const inHome = !custom;
    rows.push(inData
      ? row('key_source', 'Khóa chủ', 'warn', 'Tệp khóa chủ nằm trong thư mục dữ liệu: bản sao lưu thư mục dữ liệu sẽ kèm cả khóa.', 'Chuyển tệp khóa ra ngoài thư mục dữ liệu, đặt CLINIC_KEY_FILE trỏ tới đó và lưu một bản ở nơi riêng.', ['CLINIC_KEY_FILE'])
      : inHome
        ? row('key_source', 'Khóa chủ', 'warn', 'Khóa chủ nằm ở tệp trong thư mục nhà (.clinic) của tài khoản chạy máy chủ. Thư mục này bị xóa hoặc chuyển vào Thùng rác là mất khóa, dữ liệu mã hóa không mở lại được (sự cố Đợt 8).',
          'Chép tệp khóa sang nơi riêng (USB, két mật khẩu, máy khác), hoặc đặt CLINIC_KEY / CLINIC_KEY_FILE tới nơi cố định. Không để trong thư mục có thể bị xóa.', ['CLINIC_KEY', 'CLINIC_KEY_FILE'])
        : row('key_source', 'Khóa chủ', 'ok', 'Khóa lấy từ tệp do CLINIC_KEY_FILE chỉ định. Nhớ lưu một bản ở nơi riêng.', '', ['CLINIC_KEY_FILE']));
  } else rows.push(row('key_source', 'Khóa chủ', 'missing', 'Không đọc được nguồn khóa chủ.', 'Đặt CLINIC_KEY (64 ký tự hex) hoặc CLINIC_KEY_FILE.', ['CLINIC_KEY', 'CLINIC_KEY_FILE']));

  // Mã khôi phục khóa chủ (Đợt 10, platform/modules/keyrecovery.js): có bản cất giữ khớp khóa đang dùng thì mất tệp khóa vẫn cấp lại được.
  let kr = null; try { kr = deps.keyRecovery?.status?.() || null; } catch { kr = null; }
  if (kr) {
    rows.push(!kr.has
      ? row('key_recovery', 'Mã khôi phục khóa chủ', 'missing', 'Chưa có mã khôi phục: mất tệp khóa chủ là mất dữ liệu đã mã hóa, không cấp lại được.',
        'Bấm "Tạo mã khôi phục" ở khung bên dưới, chép hoặc in mã ra giấy, cất ở nơi riêng (két, tủ khóa).')
      : kr.matches
        ? row('key_recovery', 'Mã khôi phục khóa chủ', 'ok', `Có mã khôi phục (tạo ${String(kr.created_at).slice(0, 10)}). Mất tệp khóa: chạy node scripts/recover-key.js rồi nhập mã.`)
        : row('key_recovery', 'Mã khôi phục khóa chủ', 'warn', 'Mã khôi phục hiện có được tạo cho khóa chủ khác, không cấp lại được khóa đang dùng.', 'Tạo mã khôi phục mới ở khung bên dưới.'));
  }

  const bk = env.CLINIC_BACKUP_KEY;
  rows.push(!bk
    ? row('backup_key', 'Khóa sao lưu', 'missing', 'Chưa có khóa sao lưu: phần mềm từ chối tạo bản sao lưu (không tạo bản không mã hóa).',
      'Tạo khóa 64 ký tự hex khác khóa chủ, đặt CLINIC_BACKUP_KEY và lưu một bản ở nơi riêng.', ['CLINIC_BACKUP_KEY'])
    : !isHex64(bk) || (env.CLINIC_KEY && String(bk).toLowerCase() === String(env.CLINIC_KEY).toLowerCase())
      ? row('backup_key', 'Khóa sao lưu', 'warn', 'Khóa sao lưu không đúng dạng 64 ký tự hex hoặc trùng khóa chủ.', 'Đặt CLINIC_BACKUP_KEY là chuỗi 64 ký tự hex khác CLINIC_KEY.', ['CLINIC_BACKUP_KEY'])
      : row('backup_key', 'Khóa sao lưu', 'ok', 'Đã có khóa sao lưu riêng. Nhớ lưu một bản ở nơi riêng: mất khóa là không giải mã được bản sao lưu.', '', ['CLINIC_BACKUP_KEY']));

  // Múi giờ máy chủ: giờ địa phương, ranh giới ngày (hàng chờ, báo cáo), giờ yên tĩnh và lịch sao lưu đều theo múi giờ của tiến trình (docs/VAN_HANH.md, mục 7).
  const tzOff = deps.tzOffsetMin ?? -new Date().getTimezoneOffset();
  rows.push(tzOff === 420
    ? row('timezone', 'Múi giờ máy chủ', 'ok', 'Máy chủ chạy theo giờ Việt Nam (+07:00).', '', ['TZ'])
    : row('timezone', 'Múi giờ máy chủ', 'warn', `Máy chủ đang chạy ở UTC${tzOff >= 0 ? '+' : '-'}${String(Math.floor(Math.abs(tzOff) / 60)).padStart(2, '0')}:${String(Math.abs(tzOff) % 60).padStart(2, '0')}, không phải +07:00: ngày đổi sai giờ, giờ yên tĩnh và lịch sao lưu lệch.`,
      'Đặt TZ=Asia/Ho_Chi_Minh trong tệp môi trường (Windows: đặt múi giờ hệ thống là SE Asia Standard Time) rồi khởi động lại.', ['TZ']));

  const pu = env.PUBLIC_URL;
  rows.push(httpsOrigin(pu) ? row('public_url', 'Địa chỉ công khai (PUBLIC_URL)', 'ok', 'Đã đặt địa chỉ https.', '', ['PUBLIC_URL'])
    : httpOrigin(pu) ? row('public_url', 'Địa chỉ công khai (PUBLIC_URL)', 'warn', 'Địa chỉ đang là http, không phải https.', 'Đặt PUBLIC_URL dạng https://ten-mien-cua-ban.vn (không có dấu / ở cuối).', ['PUBLIC_URL'])
      : row('public_url', 'Địa chỉ công khai (PUBLIC_URL)', 'missing', pu ? 'Giá trị không đúng dạng địa chỉ gốc.' : 'Chưa đặt: trang công khai bỏ canonical, /sitemap.xml trả 404, mã QR tải app và địa chỉ nhận trạng thái SMS không có.',
        'Đặt PUBLIC_URL dạng https://ten-mien-cua-ban.vn (không có dấu / ở cuối).', ['PUBLIC_URL']));

  const ps = String(env.PUSH_SUBJECT || '').trim();
  const pushOk = (/^mailto:[^@\s]+@[^@\s]+\.[^@\s]+$/.test(ps) || /^https:\/\/\S+$/.test(ps)) && !/example\.|\.invalid/i.test(ps);
  rows.push(pushOk ? row('push_subject', 'Liên hệ thông báo đẩy (PUSH_SUBJECT)', 'ok', 'Đã đặt email hoặc địa chỉ liên hệ thật.', '', ['PUSH_SUBJECT'])
    : row('push_subject', 'Liên hệ thông báo đẩy (PUSH_SUBJECT)', ps ? 'warn' : 'missing', ps ? 'Giá trị là địa chỉ mẫu hoặc sai dạng: Apple và Mozilla có thể từ chối.' : 'Chưa đặt: đang dùng địa chỉ mẫu, Apple và Mozilla có thể từ chối thông báo đẩy.',
      'Đặt PUSH_SUBJECT dạng mailto:email-that@ten-mien.vn hoặc một địa chỉ https.', ['PUSH_SUBJECT']));

  for (const [key, label, svc, vars, hint] of [
    ['sms', 'Gửi tin (Zalo / SMS)', deps.sms, ['SMS_PROVIDER', 'ZALO_APP_ID', 'ZALO_APP_SECRET', 'ZALO_REFRESH_TOKEN', 'ZALO_ZNS_TEMPLATES', 'SMS_BRANDNAME', 'SMS_ESMS_API_KEY', 'SMS_ESMS_SECRET_KEY', 'SMS_SPEEDSMS_TOKEN', 'SMS_HTTP_URL', 'SMS_HTTP_SECRET', 'SMS_ADS_OPTOUT'],
      'Chọn Zalo ZNS (khai báo ứng dụng Zalo, refresh token, mã mẫu) hoặc nhà cung cấp SMS (brandname, mẫu tin), rồi điền ở mục Gửi Zalo / SMS > Cấu hình (hoặc biến SMS_*, ZALO_*).'],
    ['email', 'Gửi email', deps.email, ['EMAIL_PROVIDER', 'EMAIL_FROM', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS', 'EMAIL_HTTP_URL', 'EMAIL_HTTP_SECRET'],
      'Có tài khoản SMTP hoặc dịch vụ gửi thư, tên miền có SPF, DKIM, DMARC, rồi điền ở mục Gửi email > Cấu hình (hoặc biến EMAIL_* / SMTP_*).'],
  ]) {
    let st = null; try { st = svc?.status?.() || null; } catch { st = null; }
    if (!st) rows.push(row(key, label, 'missing', 'Cổng chưa được nạp.', hint, vars));
    else if (st.live) rows.push(row(key, label, key === 'sms' && st.ads_blocked ? 'warn' : 'ok',
      key === 'sms' && st.ads_blocked ? 'Đang gửi thật nhưng chưa có dòng từ chối quảng cáo (SMS_ADS_OPTOUT): tin quảng cáo bị chặn.' : 'Đang gửi thật.',
      key === 'sms' ? 'Đặt SMS_ADS_OPTOUT theo nhà cung cấp cấp.' : '', vars));
    else rows.push(row(key, label, 'missing', st.missing?.length ? `Đang mô phỏng (không gửi thật). Còn thiếu ${st.missing.length} ô cấu hình.` : 'Đang mô phỏng (không gửi thật).', hint, vars));
  }

  const paySecret = !!env.FINANCE_PAYGATE_SECRET, payLive = env.FINANCE_PAYGATE_MODE === 'live', bank = !!env.FINANCE_BANK_WEBHOOK_SECRET;
  rows.push(paySecret && payLive && bank ? row('payment', 'Cổng thanh toán', 'ok', 'Đã có khóa ký cổng, chế độ thật và khóa thông báo ngân hàng.', '', ['FINANCE_PAYGATE_SECRET', 'FINANCE_PAYGATE_MODE', 'FINANCE_BANK_WEBHOOK_SECRET'])
    : !paySecret && !bank ? row('payment', 'Cổng thanh toán', 'missing', 'Chưa cấu hình: thanh toán online và thông báo chuyển khoản dùng chế độ mô phỏng.', 'Ký hợp đồng cổng thanh toán và ngân hàng, đặt FINANCE_PAYGATE_SECRET, FINANCE_PAYGATE_MODE=live, FINANCE_BANK_WEBHOOK_SECRET.', ['FINANCE_PAYGATE_SECRET', 'FINANCE_PAYGATE_MODE', 'FINANCE_BANK_WEBHOOK_SECRET'])
      : row('payment', 'Cổng thanh toán', 'warn', `Cấu hình chưa đủ: ${[!paySecret && 'khóa ký cổng', !payLive && 'chế độ thật (FINANCE_PAYGATE_MODE=live)', !bank && 'khóa thông báo ngân hàng'].filter(Boolean).join(', ')}.`,
        'Đặt đủ FINANCE_PAYGATE_SECRET, FINANCE_PAYGATE_MODE=live, FINANCE_BANK_WEBHOOK_SECRET.', ['FINANCE_PAYGATE_SECRET', 'FINANCE_PAYGATE_MODE', 'FINANCE_BANK_WEBHOOK_SECRET']));

  const zKeys = Object.keys(env).filter((k) => /^ZALO_OA_(TOKEN|SECRET)(_|$)/.test(k) && env[k]);
  const zTok = zKeys.some((k) => k.startsWith('ZALO_OA_TOKEN')), zSec = zKeys.some((k) => k.startsWith('ZALO_OA_SECRET')), zHook = !!env.ZALO_WEBHOOK_SECRET;
  rows.push(zTok && zSec ? row('zalo', 'Zalo OA', 'ok', 'Đã có token và khóa ký webhook của ít nhất một phòng khám.', '', ['ZALO_OA_TOKEN_<MÃ>', 'ZALO_OA_SECRET_<MÃ>', 'ZALO_WEBHOOK_SECRET'])
    : zKeys.length || zHook ? row('zalo', 'Zalo OA', 'warn', 'Cấu hình chưa đủ: cần cả token gửi tin và khóa ký webhook.', 'Đặt ZALO_OA_TOKEN_<MÃ> và ZALO_OA_SECRET_<MÃ> cho từng phòng khám dùng Zalo.', ['ZALO_OA_TOKEN_<MÃ>', 'ZALO_OA_SECRET_<MÃ>', 'ZALO_WEBHOOK_SECRET'])
      : row('zalo', 'Zalo OA', 'missing', 'Chưa cấu hình: chatbot Zalo chạy chế độ mô phỏng.', 'Đăng ký Zalo Official Account, rồi đặt ZALO_OA_TOKEN_<MÃ>, ZALO_OA_SECRET_<MÃ>, ZALO_OA_APP_ID_<MÃ>.', ['ZALO_OA_TOKEN_<MÃ>', 'ZALO_OA_SECRET_<MÃ>', 'ZALO_OA_APP_ID_<MÃ>', 'ZALO_WEBHOOK_SECRET']));

  const c = deps.company.get();
  const need = ['name', 'tax_code', 'address', 'phone', 'email'].filter((k) => !c[k]);
  rows.push(need.length ? row('company', 'Thông tin công ty', 'missing', `Còn thiếu: ${need.map((k) => LABELS[k].toLowerCase()).join(', ')}. Chân trang trang công khai ghi "Đang cập nhật".`,
    'Nhập đủ thông tin ở khung "Thông tin công ty" bên dưới.')
    : c.ecommerce_notice ? row('company', 'Thông tin công ty', 'ok', 'Đã đủ thông tin công ty.', '')
      : row('company', 'Thông tin công ty', 'warn', 'Đủ thông tin chính. Chưa có số thông báo website với Bộ Công Thương (nếu thuộc diện phải thông báo).', 'Nhập số thông báo ở khung "Thông tin công ty" hoặc hỏi luật sư có cần không.'));

  const lp = deps.legalDir ? legalPending(deps.legalDir) : { files: 0, keys: 0, texts: 0, unreadable: true };
  let verified = false; try { verified = legalFile.get().verified === true; } catch { verified = false; }
  if (lp.unreadable) rows.push(row('legal', 'Khóa pháp lý chờ luật sư', 'warn', 'Không đọc được thư mục docs/legal-keys.', 'Kiểm tra thư mục docs/legal-keys có đi kèm bản triển khai.'));
  else rows.push(lp.keys + lp.texts > 0 || !verified
    ? row('legal', 'Khóa pháp lý chờ luật sư', 'warn', `${lp.keys} khóa và ${lp.texts} đoạn văn bản còn chờ luật sư xác nhận (${lp.files} tệp)${verified ? '' : '; tham số pháp lý chưa đánh dấu đã kiểm'}. Phần mềm chỉ ghi nhận, không tự khẳng định đúng luật.`,
      'Gửi luật sư duyệt các tệp trong docs/legal-keys, cập nhật config/legal-params.json rồi đặt verified.')
    : row('legal', 'Khóa pháp lý chờ luật sư', 'ok', 'Không còn khóa chờ luật sư.', ''));

  let demo = { users: 0, files: [], sysadminTemp: false };
  try { demo = deps.demo(); } catch { /* giữ mặc định */ }
  const demoBad = demo.users > 0 || demo.files.length > 0 || demo.sysadminTemp;
  rows.push(demoBad
    ? row('demo_accounts', 'Tài khoản mẫu và mật khẩu ban đầu', 'missing', [demo.users ? `Còn ${demo.users} tài khoản mẫu (mật khẩu chung đã công khai)` : '', demo.files.length ? `Còn ${demo.files.length} tệp mật khẩu ban đầu trong thư mục dữ liệu` : '', demo.sysadminTemp ? 'Tài khoản sysadmin chưa đổi mật khẩu ban đầu' : ''].filter(Boolean).join('. ') + '.',
      'Khóa hoặc xóa tài khoản mẫu, xóa các tệp *-initial-password.txt sau khi đổi mật khẩu, đổi mật khẩu sysadmin.')
    : row('demo_accounts', 'Tài khoản mẫu và mật khẩu ban đầu', 'ok', 'Không còn tài khoản mẫu hay tệp mật khẩu ban đầu.', ''));

  const dev = env.DEV_OTP === '1' || env.PATIENT_OTP_MOCK === '1';
  rows.push(dev ? row('dev_otp', 'Mã OTP thử (DEV_OTP)', 'warn', prod ? 'DEV_OTP hoặc PATIENT_OTP_MOCK đang đặt (chạy thật vẫn bỏ qua DEV_OTP, nhưng hãy xóa).' : 'DEV_OTP hoặc PATIENT_OTP_MOCK đang bật: mã đăng nhập hiện ngay trong phản hồi, chỉ dùng máy thử.',
    'Xóa DEV_OTP và PATIENT_OTP_MOCK khỏi tệp môi trường.', ['DEV_OTP', 'PATIENT_OTP_MOCK'])
    : row('dev_otp', 'Mã OTP thử (DEV_OTP)', 'ok', 'Không bật mã OTP thử.', '', ['DEV_OTP']));

  const summary = { ok: 0, missing: 0, warn: 0 };
  for (const r of rows) summary[r.status]++;
  return { rows, summary, ready: summary.missing === 0 };
}

// ---------- Thông tin công ty ----------
const clean = (v) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/\s+/g, ' ').trim();
function validateCompany(field, raw, fail) {
  if (raw !== null && raw !== undefined && typeof raw !== 'string') fail(400, `${LABELS[field]}: giá trị không hợp lệ`, { field });
  const s = clean(raw);
  if (!s) return '';
  const max = { name: 200, address: 300, ecommerce_notice: 200, email: 120, phone: 30, tax_code: 20 }[field];
  if (s.length > max) fail(400, `${LABELS[field]}: quá dài (tối đa ${max} ký tự)`, { field });
  if (field === 'tax_code') {
    const d = s.replace(/[\s.-]/g, '');
    if (!/^(\d{10}|\d{13})$/.test(d)) fail(400, 'Mã số thuế phải gồm 10 hoặc 13 chữ số', { field });
    return d;
  }
  if (field === 'email') { if (!EMAIL_RE.test(s)) fail(400, 'Email không đúng (ví dụ lienhe@congty.vn)', { field }); return s; }
  if (field === 'phone') {
    let p = s.replace(/[\s.\-()]/g, '');
    if (p.startsWith('+84')) p = '0' + p.slice(3);
    if (!PHONE_RE.test(p)) fail(400, 'Số điện thoại không đúng (ví dụ 0912345678, 02838123456 hoặc 1900xxxx)', { field });
    return p;
  }
  return s;
}

function migrate(pdb) {
  pdb.exec('CREATE TABLE IF NOT EXISTS company_info(key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT \'\', updated_at TEXT, updated_by TEXT)');
}

function routes(pr, pctx) {
  const { pdb, fail, audit, services } = pctx;
  const stored = () => Object.fromEntries(pdb.all('SELECT key, value FROM company_info').map((x) => [x.key, x.value]));
  const company = {
    get() {
      const s = stored(), lg = legalPlatform();
      return Object.fromEntries(FIELDS.map((k) => [k, String(s[k] || '').trim() || String(lg['company_' + k] ?? '').trim()]));
    },
  };
  services.company = company;
  const view = () => {
    const s = stored(), lg = legalPlatform(), values = company.get();
    return { values, from_legal: Object.fromEntries(FIELDS.map((k) => [k, !String(s[k] || '').trim() && !!values[k]])),
      complete: ['name', 'tax_code', 'address', 'phone', 'email'].every((k) => values[k]), labels: LABELS, legal_keys: Object.keys(lg).some((k) => k.startsWith('company_')) };
  };

  pr.get('/api/platform/company', 'sysadmin', () => view());
  pr.put('/api/platform/company', 'sysadmin', (q) => {
    const before = stored(), next = {};
    for (const [k, v] of Object.entries(q.body)) {
      if (!FIELDS.includes(k)) fail(400, `Trường không hợp lệ: ${k}`, { field: k });
      next[k] = validateCompany(k, v, fail);
    }
    const changed = Object.keys(next).filter((k) => (before[k] ?? '') !== next[k]);
    const now = new Date().toISOString();
    for (const k of changed) pdb.run('INSERT INTO company_info(key, value, updated_at, updated_by) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by', k, next[k], now, q.admin.username);
    if (changed.length) audit(q.admin, q.ip, 'update_company', null, { changed, before: Object.fromEntries(changed.map((k) => [k, before[k] ?? ''])), after: Object.fromEntries(changed.map((k) => [k, next[k]])) });
    return { ok: true, changed, ...view() };
  });

  const dataDir = () => { try { const f = pdb.all('PRAGMA database_list').find((x) => x.name === 'main')?.file; return f ? path.dirname(f) : null; } catch { return null; } };
  const legalDir = path.join(__dirname, '..', '..', 'docs', 'legal-keys');
  // Tài khoản mẫu: tìm tên đăng nhập mẫu của scripts/seed-platform-demo.js trong từng phòng khám (không đọc mật khẩu hay dữ liệu khác).
  const demo = () => {
    let users = 0;
    try {
      for (const t of pctx.tenants.list().slice(0, 200)) {
        try { users += pctx.tenants.withTenantDb(t.code, (db) => db.all('SELECT username FROM users LIMIT 5000').filter((u) => DEMO_USER.test(u.username)).length); } catch { /* phòng khám chưa mở được */ }
      }
    } catch { /* bỏ qua */ }
    const dir = dataDir();
    let files = []; try { files = dir ? fs.readdirSync(dir).filter((f) => /-initial-password\.txt$/.test(f)) : []; } catch { files = []; }
    const sa = pdb.get("SELECT must_change_password m FROM platform_admins WHERE username = 'sysadmin'");
    return { users, files, sysadminTemp: !!sa?.m };
  };
  // Gọi lúc xử lý yêu cầu: mô-đun sms / email có thể nạp sau mô-đun này.
  pr.get('/api/platform/readiness', 'sysadmin', () => {
    const C = require('../../core/crypto');
    return evaluate(process.env, { keySource: () => C.keySource(), sms: services.sms, email: services.email, company, dataDir: dataDir(), legalDir, demo, keyRecovery: services.keyRecovery });
  });
}

module.exports = { migrate, routes, evaluate, legalPending, validateCompany, DEMO_USER, LABELS };
