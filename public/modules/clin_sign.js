// Tab "Ký số hàng loạt" (KB-27): chọn các tài liệu chờ ký (bệnh án hoàn tất, giấy chuyển tuyến/nghỉ ốm, báo cáo CĐHA nháp), ký một lần cho cả lô.
// Chữ ký đang ở chế độ giả lập (mock CA); ký thật cần nhà cung cấp chữ ký số (CA).
App.view('clin_sign', async (el, App) => {
  const E = App.esc, A = '/api/clinical';
  const $ = (s, r = el) => r.querySelector(s);
  const $$ = (s, r = el) => [...r.querySelectorAll(s)];
  const DOC = { sick_leave: 'Giấy nghỉ ốm', referral: 'Giấy chuyển tuyến' };

  async function load(result) {
    const [q, certs] = await Promise.all([App.api(`${A}/sign-queue`), App.api(`${A}/certs`)]);
    const total = q.encounters.length + q.documents.length + q.imaging.length;
    const STATE = { valid: ['ok', 'Còn hiệu lực'], expired: ['bad', 'Hết hạn'], revoked: ['bad', 'Đã thu hồi'], not_yet: ['warn', 'Chưa hiệu lực'] };
    const row = (kind, id, label, who) => `<tr><td><input type="checkbox" data-k="${kind}" data-id="${E(id)}" aria-label="Chọn ${E(label)}" checked></td><td>${E(label)}</td><td>${E(who)}</td></tr>`;
    el.innerHTML = `<div class="stats"><div class="stat"><span class="label">Chờ ký</span><span class="value">${total}</span></div>
      <div class="stat"><span class="label">Chứng thư số</span><span class="value" style="font-size:15px">${certs.length ? certs.map(c => `<span class="tag ${STATE[c.state][0]}" title="${E(c.serial)}">${STATE[c.state][1]}</span>`).join(' ') : 'Giả lập (mock)'}</span></div></div>
      ${result ? `<div class="card ${result.failed ? 'warn' : ''}"><b>Đã ký ${E(result.signed)}/${E(result.total)}</b>${result.failed ? `, ${E(result.failed)} lỗi:<ul>${result.results.filter(x => !x.ok).map(x => `<li>${E(x.kind)} #${E(x.id)}: ${E(x.error)}</li>`).join('')}</ul>` : ''}</div>` : ''}
      <form id="sg" class="card"><h3>${App.icon('signature')} Tài liệu chờ ký</h3>${total ? `<div class="toolbar"><label style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" id="all" checked> Chọn tất cả</label>
        <input name="pin" type="password" placeholder="Mã PIN chữ ký số (nhập một lần)" autocomplete="off" style="min-width:230px"><button class="pri">${App.icon('signature', 14)} Ký các mục đã chọn</button></div>
        <div class="table-wrap"><table><thead><tr><th></th><th>Tài liệu</th><th>Bệnh nhân</th></tr></thead><tbody>
        ${q.encounters.map(x => row('encounters', x.id, `Bệnh án ${x.visit_code}${x.dx_primary_icd ? ' (' + x.dx_primary_icd + ')' : ''}`, `${x.full_name} (${x.patient_code})`)).join('')}
        ${q.documents.map(x => row('documents', x.id, `${DOC[x.doc_type] || x.doc_type} ${x.code}`, `${x.full_name} (${x.patient_code})`)).join('')}
        ${q.imaging.map(x => row('imaging', x.id, `Báo cáo CĐHA: ${x.service_name}`, `${x.full_name} (${x.patient_code})`)).join('')}</tbody></table></div>` : App.empty('Không có tài liệu chờ ký', 'signature')}</form>`;
    const all = $('#all');
    if (all) all.addEventListener('change', () => $$('input[data-k]').forEach(c => { c.checked = all.checked; }));
    const sg = $('#sg');
    sg.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const body = { encounters: [], documents: [], imaging: [], pin: sg.elements.pin?.value || undefined };
      $$('input[data-k]:checked').forEach(c => body[c.dataset.k].push(Number(c.dataset.id)));
      if (!body.encounters.length && !body.documents.length && !body.imaging.length) return App.toast('Chưa chọn tài liệu', true);
      const r = await App.api(`${A}/sign-batch`, 'POST', body);
      App.toast(`Đã ký ${r.signed}/${r.total}`, !!r.failed); load(r);
    });
  }
  await load();
});
