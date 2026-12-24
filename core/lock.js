// Khóa tệp giữa các tiến trình (đồng bộ). Dùng khi nhiều tiến trình cùng mở một CSDL lần đầu để chạy migration (CREATE TABLE / ALTER TABLE
// ADD COLUMN) lần lượt, không tiến trình nào gặp lỗi "duplicate column". Khóa = tạo tệp độc quyền (flag 'wx'); tệp quá hạn
// (tiến trình giữ khóa chết giữa chừng) bị gỡ sau staleMs.
const fs = require('node:fs');

const sleep = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { const t = Date.now() + ms; while (Date.now() < t); } };

// Lấy khóa, trả hàm nhả khóa.
function acquire(file, { timeoutMs = 60e3, staleMs = 120e3 } = {}) {
  const t0 = Date.now();
  let fd = null;
  for (;;) {
    try { fd = fs.openSync(file, 'wx'); try { fs.writeSync(fd, String(process.pid)); } catch { /* bỏ qua */ } break; }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try {
        const age = Date.now() - fs.statSync(file).mtimeMs;
        let dead = false;
        if (age > 500) { const pid = Number(fs.readFileSync(file, 'utf8')); if (pid > 0) { try { process.kill(pid, 0); } catch (k) { dead = k.code === 'ESRCH'; } } }
        if (dead || age > staleMs) { fs.unlinkSync(file); continue; }
      } catch { /* tiến trình khác vừa gỡ */ }
      if (Date.now() - t0 > timeoutMs) throw new Error('Chờ khóa mở CSDL quá lâu: ' + file);
      sleep(20 + Math.floor(Math.random() * 30));
    }
  }
  let done = false;
  return () => { if (done) return; done = true; try { fs.closeSync(fd); } catch { /* bỏ qua */ } try { fs.unlinkSync(file); } catch { /* bỏ qua */ } };
}

function withFileLock(file, fn, o) { const release = acquire(file, o); try { return fn(); } finally { release(); } }

module.exports = { withFileLock, acquire };
