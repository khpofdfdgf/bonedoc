// Kịch bản Đợt 10: /platform > Cấu hình hệ thống > khung "Mã khôi phục khóa chủ". Sai mật khẩu báo đúng ô; đúng mật khẩu hiện mã MỘT lần;
// "Tôi đã cất mã" -> "Đã có mã", dòng "Mã khôi phục khóa chủ" trong bảng đổi từ Thiếu sang Đạt.
//   node scripts/ui-check.js --build --entries index,platform --users none --flow scripts/ui-flows/kr10.js --out "$env:KIROCREW_SCRATCH\kr-kr10"
module.exports = async ({ B, base, pw, step, shot }) => {
  const rowStatus = () => B.ev("(() => { const r = [...document.querySelectorAll('[data-page=readiness] tbody tr')].find((x) => x.textContent.includes('Mã khôi phục khóa chủ')); const s = r && r.querySelector('[data-status]'); return s ? s.dataset.status : null; })()");

  await step('/platform: Cấu hình hệ thống có khung "Mã khôi phục khóa chủ"; dòng mã khôi phục đang Thiếu', async () => {
    const r = await B.loginPlatform(base, pw);
    if (!r.ok || !r.keys.includes('readiness')) return false;
    await B.click('#nav button[data-k="readiness"]');
    if (!(await B.waitFor("document.querySelector('[data-card=key-recovery] [data-form=key-recovery]')"))) return false;
    if (!(await B.waitFor("[...document.querySelectorAll('[data-page=readiness] tbody tr')].some((x) => x.textContent.includes('Mã khôi phục khóa chủ'))"))) return false;
    return (await rowStatus()) === 'missing' ? 'Thiếu' : false;
  });

  await step('sai mật khẩu: lỗi hiện ở ô mật khẩu, không có mã', async () => {
    await B.type('[data-form=key-recovery] [name=password]', 'SaiMatKhau123');
    await B.click('[data-form=key-recovery] button[type=submit]');
    const err = await B.waitFor("(() => { const i = document.querySelector('[data-form=key-recovery] [name=password]'); const l = i && i.closest('label'); const e = l && l.querySelector('.field-err'); return e ? e.textContent : null; })()");
    return err && !(await B.exists('[data-card=key-recovery] [data-code]')) ? err : false;
  });

  await step('đúng mật khẩu: mã 32 ký tự hiện một lần; "Tôi đã cất mã" -> Đã có mã, dòng trong bảng Đạt', async () => {
    await B.type('[data-form=key-recovery] [name=password]', pw);
    await B.click('[data-form=key-recovery] button[type=submit]');
    const code = await B.waitFor("(document.querySelector('[data-card=key-recovery] [data-code]') || {}).textContent || null");
    await shot('ma-khoi-phuc');
    if (!/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){7}$/.test(String(code || ''))) return false;
    await B.click('[data-card=key-recovery] [data-a=done]');
    const done = await B.waitFor("(() => { const s = document.querySelector('[data-card=key-recovery] [data-f=status]'); return !!s && /Đã có mã/.test(s.textContent) && !document.querySelector('[data-card=key-recovery] [data-code]'); })()");
    const ok = await B.waitFor("(() => { const r = [...document.querySelectorAll('[data-page=readiness] tbody tr')].find((x) => x.textContent.includes('Mã khôi phục khóa chủ')); const s = r && r.querySelector('[data-status]'); return !!s && s.dataset.status === 'ok'; })()");
    await shot('da-co-ma');
    return done && ok ? `mã ${String(code).slice(0, 4)}-..., Đạt` : false;
  });
};
