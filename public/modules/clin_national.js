// Tab "Đơn thuốc quốc gia": theo dõi đơn đã gửi / chưa gửi / lỗi liên thông (chế độ mô phỏng, cần đăng ký với cơ quan quản lý để dùng thật).
App.view('clin_national', async (el, App) => {
  const E = App.esc, A = '/api/clinical/national';
  const ST = { pending: ['warn', 'Chưa gửi'], sent: ['ok', 'Đã gửi'], error: ['warn', 'Lỗi, sẽ thử lại'], failed: ['bad', 'Lỗi, quá số lần tự động'] };
  const f = { status: '' };
  async function load() {
    const r = await App.api(`${A}/queue${f.status ? `?status=${f.status}` : ''}`);
    el.innerHTML = `<div class="stats">${Object.entries(ST).map(([k, v]) => `<div class="stat"><span class="label">${v[1]}</span><span class="value" ${k === 'failed' && r.summary[k] ? 'style="color:var(--bad)"' : ''}>${r.summary[k] ?? 0}</span></div>`).join('')}</div>
      <div class="toolbar"><select id="fs" aria-label="Lọc trạng thái"><option value="">Mọi trạng thái</option>${Object.entries(ST).map(([k, v]) => `<option value="${k}" ${f.status === k ? 'selected' : ''}>${v[1]}</option>`).join('')}</select>
        <button id="retry">${App.icon('refresh')} Thử gửi lại các đơn đến hạn</button><span class="grow"></span>
        <span class="tag ${r.mode === 'mock' ? 'warn' : 'ok'}">${r.mode === 'mock' ? 'Chế độ mô phỏng: chưa gửi tới hệ thống thật' : 'Chế độ ' + E(r.mode)}</span></div>
      <div class="card">${r.items.length ? `<div class="table-wrap"><table><thead><tr><th>Mã đơn</th><th>Bệnh nhân</th><th>Bác sĩ</th><th>Lúc kê</th><th>Mã liên thông</th><th>Trạng thái</th><th class="num">Số lần</th><th>Lỗi / thử lại lúc</th><th></th></tr></thead><tbody>${r.items.map(x => `<tr>
        <td>${E(x.rx_code)}</td><td>${E(x.patient_name)}</td><td>${E(x.doctor_name)}</td><td>${E(App.date(x.issued_at))}</td><td>${E(x.national_rx_code || '')}</td>
        <td><span class="tag ${ST[x.status][0]}">${E(ST[x.status][1])}</span></td><td class="num">${E(x.attempts)}/${E(r.max_attempts)}</td>
        <td class="muted">${E(x.last_error || '')} ${x.next_try_at ? E(App.date(x.next_try_at)) : ''}</td>
        <td>${x.status !== 'sent' ? `<button data-rs="${E(x.id)}">${App.icon('upload', 14)} Gửi lại</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : App.empty('Chưa có đơn nào trong hàng đợi liên thông', 'pill')}</div>
      <p class="muted">Đơn lỗi tự gửi lại tối đa ${E(r.max_attempts)} lần (giãn cách tăng dần); quá số lần thì chuyển "Lỗi, quá số lần tự động" và cần gửi lại thủ công.</p>`;
    el.querySelector('#fs').addEventListener('change', (e) => { f.status = e.target.value; load(); });
    el.querySelector('#retry').addEventListener('click', async () => { const x = await App.api(`${A}/retry`, 'POST', {}); App.toast(`Đã xử lý ${x.processed} đơn, gửi được ${x.sent}`); load(); });
    el.querySelectorAll('[data-rs]').forEach(b => b.addEventListener('click', async () => {
      const x = await App.api(`${A}/${b.dataset.rs}/resend`, 'POST', {}); App.toast(x.ok ? 'Đã gửi' : `Chưa gửi được: ${x.error}`, !x.ok); load();
    }));
  }
  await load();
});
