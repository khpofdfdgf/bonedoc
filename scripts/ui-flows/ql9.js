// Kịch bản nhóm QL (Đợt 9): chủ phòng khám đặt lịch sao lưu tự động trên trang Sao lưu; phiếu khảo sát công khai /khao-sat/PK001/<mã> ở 390 px
// (điền, gửi, trang cảm ơn), gửi lần 2 bị từ chối, mở lại phiếu đã dùng -> báo đã trả lời.
//   Remove-Item Env:WEB_OUT,Env:WEB_ENTRIES,Env:DATA_DIR,Env:WEB_DIST,Env:WEB_STAFF_SCREENS,Env:WEB_PATIENT_SCREENS,Env:WEB_PATIENT_CARDS,Env:WEB_PAGES,Env:PUBLIC_URL -ErrorAction SilentlyContinue
//   $env:CLINIC_BACKUP_KEY = ('b' * 64); $env:SCHED_OFF = '1'     # khóa sao lưu riêng (khác CLINIC_KEY); tắt bộ chạy định kỳ để kịch bản không phụ thuộc giờ
//   node scripts/ui-check.js --build --entries index,site --users none --flow scripts/ui-flows/ql9.js --out "$env:KIROCREW_SCRATCH\ql-ql9"
// Bước thất bại: ném lỗi (trả chuỗi chỉ là ghi chú).
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const ST = require('./_lib/staff');

module.exports = async ({ B, base, step, shot, login }) => {
  const DESKTOP = { w: 1280, h: 860, mobile: false }, PHONE = { w: 390, h: 844, mobile: true };
  const must = (cond, msg) => { if (!cond) throw new Error(msg); };
  const stamp = String(Date.now()).slice(-6), NAME = 'Lê Thị Khảo Sát ' + stamp, TEL = '09' + stamp + '34';
  const ctx = {};
  const i = process.argv.indexOf('--out');
  must(i >= 0, 'ql9 cần --out để tìm CSDL của máy chủ tạm');
  const dbFile = path.join(path.resolve(process.argv[i + 1]), 'data', 'tenants', 'PK001', 'clinic.db');
  const noOverflow = async () => { const o = await B.ev('document.documentElement.scrollWidth - document.documentElement.clientWidth'); must(o <= 1, 'trang tràn ngang ' + o + 'px'); };
  const toast = () => B.waitFor("(document.querySelector('#toast')||{}).textContent");

  await step('Sao lưu: chủ phòng khám bật lịch mỗi ngày 03:00, giữ 3 bản, lưu và tải lại vẫn còn', async () => {
    await B.viewport(DESKTOP);
    await login('chu_pk');
    await B.goto(base + '/quan-ly#adm_backup');
    await ST.reload(B);
    must(await B.waitFor("document.querySelector('[data-card=schedule]')", 15000), 'không thấy thẻ Lịch sao lưu tự động');
    must(await B.ev("!document.querySelector('[data-card=schedule] input[name=enabled]').checked"), 'mặc định phải TẮT');
    await B.click('[data-card=schedule] input[name=enabled]');
    await B.select('[data-card=schedule] select[name=mode]', 'daily');
    await B.select('[data-card=schedule] select[name=hour]', '3');
    await B.type('[data-card=schedule] input[name=keep_n]', '3');
    await shot('sao-luu-dat-lich');
    await B.click('[data-card=schedule] [data-a=save-schedule]');
    must(/Đã lưu lịch sao lưu/.test(await toast() || ''), 'không thấy thông báo đã lưu: ' + await toast());
    await ST.reload(B);
    must(await B.waitFor("document.querySelector('[data-card=schedule] input[name=enabled]')?.checked", 15000), 'sau khi tải lại, lịch phải còn bật');
    const v = await B.ev("({ hour: document.querySelector('[data-card=schedule] select[name=hour]').value, keep: document.querySelector('[data-card=schedule] input[name=keep_n]').value })");
    must(v.hour === '3' && v.keep === '3', 'giá trị lưu: ' + JSON.stringify(v));
    const t = await B.text('[data-card=schedule]');
    must(/chưa có/.test(t), 'chưa chạy lần nào: ' + t.slice(0, 160));
    await shot('sao-luu-da-luu');
    return 'đã lưu: mỗi ngày 03:00, giữ 3 bản';
  });

  await step('Sao lưu: máy chủ từ chối giá trị sai (giữ 0 bản), lịch cũ giữ nguyên', async () => {
    const bad = await ST.api(B, 'PUT', '/api/adm/backups/schedule', { keep_n: 0 });
    must(bad.status === 400, 'giữ 0 bản phải bị từ chối 400, nhận ' + bad.status);
    const r = await ST.api(B, 'GET', '/api/adm/backups/schedule');
    must(r.status === 200 && r.data.keep_n === 3 && r.data.enabled === true, 'lịch cũ phải giữ nguyên: ' + JSON.stringify(r.data).slice(0, 160));
    B.clearIssues();
  });

  await step('dựng phiếu khảo sát: bệnh nhân, lượt khám xong, mời gửi bằng API', async () => {
    await login('tieptan_kv1');
    await B.goto(base + '/quan-ly');
    const p = await ST.api(B, 'POST', '/api/reception/patients', { full_name: NAME, dob: '1991-02-03', gender: 'female', phone: TEL, consent: true });
    must(p.status === 200, 'tạo bệnh nhân: ' + JSON.stringify(p.data));
    const v = await ST.api(B, 'POST', '/api/reception/visits', { patient_id: p.data.id });
    must(v.status === 200, 'tạo lượt khám: ' + JSON.stringify(v.data));
    ctx.vid = v.data.id;
    const db = new DatabaseSync(dbFile);
    db.exec('PRAGMA busy_timeout = 5000');
    const nowL = new Date(Date.now() - 40 * 60000), p2 = (n) => String(n).padStart(2, '0');
    const loc = `${nowL.getFullYear()}-${p2(nowL.getMonth() + 1)}-${p2(nowL.getDate())}T${p2(nowL.getHours())}:${p2(nowL.getMinutes())}:00`;
    db.prepare("UPDATE visits SET status = 'done', finished_at = ? WHERE id = ?").run(loc, ctx.vid);
    const s = await ST.api(B, 'POST', '/api/crm/surveys/send', { visit_id: ctx.vid });
    must(s.status === 200, 'mời khảo sát: ' + JSON.stringify(s.data));
    const body = db.prepare('SELECT body FROM crm_outbox WHERE dedupe_key = ?').get('survey:' + ctx.vid).body;
    db.close();
    const m = /\/khao-sat\/PK001\/([A-Za-z0-9_-]{16,128})/.exec(body);
    must(m, 'thư mời thiếu liên kết đúng dạng: ' + body);
    must(!body.includes(NAME) && !body.includes(TEL), 'thư mời không được có tên / SĐT');
    ctx.token = m[1];
    return 'liên kết /khao-sat/PK001/<' + ctx.token.length + ' ký tự>';
  });

  await step('phiếu công khai ở 390 px: không tên / SĐT, noindex, câu hỏi hiện đủ', async () => {
    await B.viewport(PHONE);
    await B.goto(base + `/khao-sat/PK001/${ctx.token}`);
    must(await B.waitFor("document.querySelector('[data-survey=form]')", 15000), 'không thấy phiếu: ' + (await B.text('body')).slice(0, 200));
    const html = await B.ev('document.documentElement.outerHTML');
    must(!html.includes(NAME) && !html.includes(TEL), 'trang lộ tên / SĐT người bệnh');
    must(await B.ev("document.querySelector('meta[name=robots]')?.content === 'noindex'"), 'thiếu thẻ noindex');
    must(await B.ev("document.querySelectorAll('.sv-q').length >= 3"), 'thiếu câu hỏi');
    await noOverflow();
    await shot('phieu-390-trong');
    return (await B.ev('document.title')) || '';
  });

  await step('điền phiếu: chọn điểm, gõ ý kiến, gửi -> trang cảm ơn', async () => {
    const pick = (q, v) => B.ev(`(() => { const f = document.querySelectorAll('.sv-q')[${q}]; const l = [...f.querySelectorAll('label.sv-opt')].find((x) => x.querySelector('span').textContent === ${JSON.stringify(String(v))}); if (!l) return false; l.click(); return true; })()`);
    // gửi thiếu câu đầu: báo lỗi, không gửi
    await B.click('[data-survey=submit]');
    must(await B.waitFor("document.querySelector('[data-survey=error]')"), 'thiếu thông báo lỗi khi chưa chọn điểm');
    must(await pick(0, 9), 'không chọn được điểm 9');
    must(await pick(1, 5), 'không chọn được mức 5');
    must(await pick(2, 4), 'không chọn được mức 4');
    await B.type('textarea[name=comment]', 'Bác sĩ nhiệt tình, chờ hơi lâu một chút.');
    await noOverflow();
    await shot('phieu-390-da-dien');
    await B.click('[data-survey=submit]');
    must(await B.waitFor("document.querySelector('[data-survey=done]')", 15000), 'không thấy trang cảm ơn: ' + (await B.text('body')).slice(0, 200));
    await noOverflow();
    await shot('phieu-390-cam-on');
    const db = new DatabaseSync(dbFile);
    const f = db.prepare("SELECT nps, comment FROM crm_feedback WHERE kind = 'survey' AND visit_id = ?").get(ctx.vid);
    db.close();
    must(f && f.nps === 9, 'phiếu chưa lưu: ' + JSON.stringify(f));
    must(String(f.comment).startsWith('enc1:'), 'ý kiến tự do phải lưu dạng mã hóa');
    return 'NPS 9, ý kiến lưu mã hóa';
  });

  await step('gửi lần 2 bị từ chối (409); mở lại phiếu đã dùng -> báo đã trả lời', async () => {
    const r2 = await B.ev(`fetch('/api/public/survey/${ctx.token}?clinic=PK001', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'clinic' }, body: JSON.stringify({ answers: { nps: 10 } }) }).then((r) => r.status)`);
    must(r2 === 409, 'gửi lần 2 phải bị từ chối 409, nhận ' + r2);
    await B.goto(base + `/khao-sat/PK001/${ctx.token}`);
    must(await B.waitFor("/đã được trả lời/.test(document.body.innerText)", 15000), 'phiếu đã dùng phải báo đã trả lời: ' + (await B.text('body')).slice(0, 200));
    await noOverflow();
    await shot('phieu-390-da-dung');
    await new Promise((r) => setTimeout(r, 300)); B.clearIssues();   // trang 404 là đúng chủ ý: bỏ dòng console của trình duyệt
    const bad = await B.ev("fetch('/api/public/survey/" + 'x'.repeat(32) + "?clinic=PK001').then((r) => r.status)");
    must(bad === 404, 'mã sai phải 404, nhận ' + bad);
    B.clearIssues();
  });
};
