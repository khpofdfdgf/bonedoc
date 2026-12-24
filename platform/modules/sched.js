// Bộ chạy định kỳ của nền tảng (Đợt 9, QL-24 / QL-20). Phòng khám chỉ được mở khi có yêu cầu, nên việc theo lịch của phòng khám
// (sao lưu tự động, gửi báo cáo theo lịch) do nền tảng gọi: mỗi vòng lặp qua các phòng khám chưa đóng và gọi
//   services.backup.runDue()   (modules/admin/ext.js)
//   services.reports.runDue()  (modules/admin/reports.js)
// Lỗi của một phòng khám (hoặc một việc) không chặn phòng khám / việc khác. SCHED_OFF=1: tắt (kiểm thử).
// shortcut: một tiến trình, tuần tự từng phòng khám; nhiều trăm phòng khám thì chia lô hoặc dùng hàng đợi riêng.
const runtime = require('../../core/runtime');
const FIRST_MS = 60e3, EVERY_MS = 5 * 60e3;
const JOBS = [['backup', 'runDue'], ['reports', 'runDue'], ['refill', 'runDue']];   // refill: KB-26 nhắc thuốc mạn tính (modules/clinical/refill.js)

// Chạy một vòng. Trả { tenants, errors: [{ code, job, error }] }.
function runOnce(tenants, log = () => {}) {
  const out = { tenants: 0, errors: [] };
  for (const t of tenants.list()) {
    if (t.status === 'closed') continue;
    out.tenants++;
    for (const [svc, fn] of JOBS) {
      try { tenants.call(t.code, (s) => s[svc]?.[fn]?.()); }
      catch (e) { out.errors.push({ code: t.code, job: svc, error: String(e?.message || e).slice(0, 200) }); try { log('[sched]', t.code, svc, e?.message || e); } catch { /* nhật ký lỗi không được làm hỏng vòng chạy */ } }
    }
  }
  return out;
}

function routes(pr, pctx) {
  pctx.sched = { runOnce: () => runOnce(pctx.tenants, pctx.log) };
  if (process.env.SCHED_OFF === '1') return;
  let busy = false;
  const tick = () => { if (busy || !runtime.isLeader()) return; busy = true; try { runOnce(pctx.tenants, pctx.log); } catch { /* CSDL nền tảng đã đóng: thử lại ở vòng sau */ } finally { busy = false; } };
  setTimeout(tick, FIRST_MS).unref(); setInterval(tick, EVERY_MS).unref();
}

module.exports = { routes, runOnce };
