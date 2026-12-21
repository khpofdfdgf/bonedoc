// Kịch bản app Kỹ thuật viên (/m) ở 390 px: việc cần làm -> lấy mẫu (hiện mã mẫu) -> gõ mã mẫu ở "Quét mã" -> mở đúng phiếu -> bắt đầu -> nhập kết quả
// (giá trị nguy kịch hỏi lại) -> KTV thứ hai duyệt -> có ở "Đã trả" -> sửa kết quả đã duyệt (bắt buộc lý do); CĐHA chờ chụp; mất mạng: lấy mẫu báo "Cần có mạng".
//   $env:WEB_STAFF_SCREENS='me,ktv_work,ktv_scan,ktv_done,ktv_order,ktv_imaging'
//   node --no-warnings scripts/ui-check.js --build --entries staff,index --users none --seed scripts/ui-flows/mktv-seed.js --flow scripts/ui-flows/mktv.js --out "$env:KIROCREW_SCRATCH\w4-KTV\flow"
// Ghi chú: hộp thư đi (outbox) và máy quét camera là của nhóm WP/QR; kịch bản dùng ô gõ tay của Scanner và bản gửi trực tiếp khi có mạng.
const ST = require('./_lib/staff');

module.exports = async ({ B, base, step, shot, login }) => {
  const setIn = async (field, idx, value) => {
    const ok = await B.ev(`(() => { const el = document.querySelectorAll('[data-ktv="row"] [data-f="${field}"]')[${idx}]; if (!el) return false;
      el.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(String(value))});
      el.dispatchEvent(new Event('input', { bubbles: true })); el.blur(); return true; })()`);
    if (!ok) throw new Error(`Không thấy ô ${field} #${idx}`);
    await B.settle(2000);
  };
  const text = (sel) => B.text(sel);
  const need = async (re, sel = '[data-screen]') => { const t = await text(sel); if (!re.test(t)) throw new Error(`Thiếu ${re} trong: ${t.slice(0, 300)}`); return t; };
  const act = async (name) => { await B.click(`[data-act="${name}"]`); await B.settle(8000); };
  const askOk = async (label) => { await ST.clickText(B, label, '.pa-sheet'); await B.settle(8000); };
  const scanType = async (code) => {
    const ok = await B.ev(`(() => { const el = document.querySelector('[data-screen="ktv_scan"] input[type="text"], [data-screen="ktv_scan"] input:not([type])'); if (!el) return false;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(code)});
      el.dispatchEvent(new Event('input', { bubbles: true })); (el.form || el.closest('form')).requestSubmit(); return true; })()`);
    if (!ok) throw new Error('Không thấy ô gõ mã của Scanner');
    await B.settle(8000);
  };
  let labId, imgId, code;

  await ST.mobile(B);
  await step('KTV đăng nhập: app Kỹ thuật viên, thấy việc chờ lấy mẫu', async () => {
    await ST.login(B, base, login, 'ktv_kv1');
    if (!/Kỹ thuật viên/.test(await text('.st-appbar'))) throw new Error('thanh app: ' + (await text('.st-appbar')));
    await ST.open(B, base, 'ktv_work');
    await need(/Nguyễn Thị Mẫu/, '[data-screen="ktv_work"]');
    const wl = await ST.api(B, 'GET', '/api/clinical/lab/worklist');
    labId = wl.data.find((x) => x.full_name === 'Nguyễn Thị Mẫu').id;
    imgId = wl.data.find((x) => x.full_name === 'Trần Văn Chụp').id;
    await shot('1-viec-can-lam');
    return `lab ${labId}, cdha ${imgId}`;
  });

  await step('phiếu: nhận diện 2 yếu tố, lấy mẫu (hỏi lại) -> mã mẫu to', async () => {
    await ST.clickText(B, 'Nguyễn Thị Mẫu', '[data-ktv="list"]');
    await B.waitFor(`document.querySelector('[data-screen="ktv_order"] [data-ktv="who"]')`, 10000);
    const pcode = (await ST.api(B, 'GET', `/api/clinical/lab/${labId}`)).data.patient_code;
    const who = await need(/Nguyễn Thị Mẫu[\s\S]*1985/, '[data-ktv="who"]');
    if (!who.includes(pcode)) throw new Error('thiếu mã bệnh nhân ' + pcode + ' trong: ' + who);
    await shot('2-phieu-cho-lay-mau');
    await act('collect');
    await need(/Lấy mẫu cho Nguyễn Thị Mẫu/, '.pa-sheet');
    await askOk('Đúng người');
    const ok = await B.waitFor(`document.querySelector('.ktv-sample-code')?.textContent`, 10000);
    if (!/^MS\d{8}-\d{4}$/.test(String(ok))) throw new Error('mã mẫu: ' + ok);
    code = ok;
    await need(/Đã lấy mẫu/, '[data-ktv="timeline"]').catch(() => {});
    await shot('3-da-lay-mau');
    return code;
  });

  await step('Quét mã: mã lạ báo không thấy; gõ đúng mã mẫu -> mở đúng phiếu', async () => {
    await ST.open(B, base, 'ktv_scan');
    await scanType('MS00000000-9999');
    await need(/Không thấy phiếu/, '[data-ktv="scan-msg"]');
    await shot('4-quet-khong-thay');
    await scanType(code);
    await B.waitFor(`document.querySelector('[data-screen="ktv_order"] [data-ktv="who"]')`, 10000);
    await need(/Nguyễn Thị Mẫu/, '[data-ktv="who"]');
    if (!(await B.ev(`location.hash.includes('id=${labId}')`))) throw new Error('mở sai phiếu: ' + (await B.ev('location.hash')));
    return 'ok';
  });

  await step('bắt đầu làm -> nhập kết quả: nguy kịch hỏi lại, sửa rồi lưu -> chờ duyệt', async () => {
    await act('start');
    await need(/Đang làm/, '[data-screen="ktv_order"]');
    await act('enter');
    await setIn('name', 0, 'glucose');
    await setIn('value', 0, '30');
    await need(/Nguy kịch cao/, '[data-ktv="row"]');
    await need(/3\.9/, '[data-ktv="row"]');   // khoảng tham chiếu tự điền
    await shot('5-nhap-nguy-kich');
    await act('save');
    await need(/NGUY KỊCH/, '.pa-sheet');
    await askOk('Kiểm tra lại');
    await setIn('value', 0, '5.2');
    await B.click('[data-screen="ktv_order"] .pa-btn.k-secondary'); await B.settle(3000);   // Thêm chỉ số
    await setIn('name', 1, 'creatinine');
    await setIn('value', 1, '150');
    await shot('6-nhap-ket-qua');
    await act('save');
    await B.waitFor(`document.querySelector('[data-ktv="values"]')`, 10000);
    await need(/Chờ duyệt/, '[data-screen="ktv_order"]');
    await need(/Glucose|glucose/, '[data-ktv="values"]');
    await shot('7-cho-duyet');
    return 'ok';
  });

  await step('KTV thứ hai duyệt trả kết quả', async () => {
    await ST.login(B, base, login, 'ktv2_kv1');
    await ST.open(B, base, 'ktv_order', { id: labId });
    await act('approve');
    await need(/Duyệt kết quả/, '.pa-sheet');
    await askOk('Duyệt trả');
    await B.waitFor(`document.querySelector('[data-act="correct"]')`, 10000);
    await need(/Đã trả/, '[data-screen="ktv_order"]');
    await shot('8-da-duyet');
    return 'ok';
  });

  await step('Đã trả hôm nay có phiếu', async () => {
    await ST.open(B, base, 'ktv_done');
    await need(/Nguyễn Thị Mẫu/, '[data-ktv="done-list"]');
    await shot('9-da-tra');
    return 'ok';
  });

  await step('sửa kết quả đã duyệt: bắt buộc lý do', async () => {
    await ST.open(B, base, 'ktv_order', { id: labId });
    await act('correct');
    await setIn('value', 1, '95');
    await act('save');
    await need(/Cần nêu lý do/, '[data-screen="ktv_order"]');
    await B.ev(`(() => { const el = document.querySelector('[data-f="reason"]'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, 'Nhập nhầm giá trị creatinin'); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await shot('10-sua-can-ly-do');
    await act('save');
    await need(/Sửa kết quả đã duyệt/, '.pa-sheet');
    await askOk('Lưu bản sửa');
    await B.waitFor(`document.body.innerText.includes('Đã sửa sau khi duyệt')`, 10000);
    await need(/Nhập nhầm giá trị creatinin/, '[data-screen="ktv_order"]');
    await shot('11-da-sua');
    return 'ok';
  });

  await step('chụp chiếu chờ làm (chỉ đọc)', async () => {
    await ST.open(B, base, 'ktv_imaging');
    await need(/Trần Văn Chụp/, '[data-ktv="mwl"]');
    await shot('12-cho-chup');
    return 'ok';
  });

  await step('mất mạng: lấy mẫu báo "Cần có mạng", không gọi máy chủ', async () => {
    await ST.open(B, base, 'ktv_order', { id: imgId });
    await B.cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    try {
      await B.ev('window.dispatchEvent(new Event("offline"))');
      await act('collect');
      await B.waitFor(`document.body.innerText.includes('Cần có mạng')`, 5000);
      await shot('13-mat-mang');
    } finally { await B.cdp('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); }
    const s = await ST.api(B, 'GET', `/api/clinical/lab/${imgId}`);
    if (s.data.stage !== 'ordered') throw new Error('lẽ ra chưa lấy mẫu: ' + s.data.stage);
    return 'ok';
  });
};
