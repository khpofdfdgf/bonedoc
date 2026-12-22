// Kịch bản app Đọc phim (/m, đợt 5, nhóm DPM), 390 px. Dữ liệu: mdp-seed.js (2 ca đối tác có ảnh DICOM: Khẩn + Thường; 1 chỉ định nội bộ có ảnh đính kèm).
//   bsdoc_cdha (đối tác): danh sách chờ đọc -> mở ca -> xem ảnh toàn màn hình -> nguy kịch cần ghi chú -> ký và nộp -> rời "Chờ đọc", có ở "Đã đọc";
//                         lưu nháp khi mất mạng (hộp thư đi), ký khi mất mạng bị chặn.
//   bacsi_kv1 (nội bộ):   đổi sang app Đọc phim -> danh sách không có ca đã gửi đối tác -> đọc -> duyệt và ký -> ở "Đã đọc".
// Route 6.1 chưa có (DPS chưa xong): phần đối tác chỉ kiểm màn hình báo "Đang cập nhật" êm.
//   $env:WEB_STAFF_SCREENS='me,dp_work,dp_read,dp_done'; node scripts/ui-check.js --build --entries staff,index --users none --seed scripts/ui-flows/mdp-seed.js --flow scripts/ui-flows/mdp.js --out "$env:KIROCREW_SCRATCH\w5-DPM\flow"
const ST = require('./_lib/staff');

module.exports = async ({ B, base, step, shot, login, sleep }) => {
  await ST.mobile(B);
  const api = (m, u, b) => ST.api(B, m, u, b);
  const S = {};
  const noHScroll = async (what) => { if (!(await B.ev('document.documentElement.scrollWidth <= window.innerWidth + 1'))) throw new Error('cuộn ngang ở 390 px: ' + what); };
  const tap = (text, root = 'body') => ST.clickText(B, text, root);
  const toastText = () => B.waitFor("(document.querySelector('#toast')||{}).textContent");
  const screen = (k) => `[data-screen="${k}"]`;
  const paintedViewer = () => B.waitFor(`(() => { const c = document.querySelector('[data-role="dp-viewer"] canvas'); if (!c || !c.width) return false;
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < d.length; i += 4) if (d[i] > 80) return true; return false; })()`, 15000);
  const openViewer = async () => {
    await tap('Xem ảnh toàn màn hình');
    if (!(await B.waitFor("document.querySelector('[data-role=\"dp-full\"]')"))) throw new Error('không mở được khung xem ảnh');
    if (!(await paintedViewer())) throw new Error('canvas không có điểm ảnh sáng: ' + (await B.text('[data-role="dp-full"]')).slice(0, 200));
    const r = await B.ev(`(() => { const e = document.querySelector('[data-role="dp-full"]').getBoundingClientRect(); return [Math.round(e.width), Math.round(e.height)]; })()`);
    if (r[0] < 389 || r[1] < 800) throw new Error('khung ảnh chưa toàn màn hình: ' + r);
    if (!/Đọc trên điện thoại/.test(await B.text('[data-role="dp-full"]'))) throw new Error('thiếu dòng nhắc đọc trên điện thoại');
    return r;
  };
  const closeViewer = async () => { await B.click('[data-role="dp-full-close"]'); if (await B.exists('[data-role="dp-full"]')) throw new Error('khung ảnh chưa đóng'); };
  const openCase = async (name) => {
    const ok = await B.ev(`(() => { const a = [...document.querySelectorAll('[data-role="dp-list"] a')].find((x) => x.textContent.includes(${JSON.stringify(name)})); if (!a) return false; a.click(); return true; })()`);
    if (!ok) throw new Error('không thấy ca ' + name + ' trong danh sách: ' + (await B.text(screen('dp_work'))).slice(0, 300));
    if (!(await B.waitFor("document.querySelector('[data-role=\"dp-read\"]')", 15000))) throw new Error('không mở được ca: ' + (await B.text('.pa-main')).slice(0, 200));
  };
  const errText = () => B.ev(`[...document.querySelectorAll('[data-screen="dp_read"] .pa-err')].map((e) => e.textContent).join(' | ')`);

  // ---------- đối tác ----------
  let ptlReady = false;
  await step('bsdoc_cdha: app Đọc phim mặc định, tab Chờ đọc + Đã đọc', async () => {
    await ST.login(B, base, login, 'bsdoc_cdha');
    const bar = await B.text('.st-appbar');
    if (!/Đọc phim/.test(bar)) throw new Error('thanh app: ' + bar);
    for (const t of ['dp_work', 'dp_done']) if (!(await B.exists(`.pa-tabs a[href="#${t}"]`))) throw new Error('thiếu tab ' + t);
    ptlReady = (await api('GET', '/api/imaging/ptl/worklist')).status === 200;
    return bar + (ptlReady ? ' (route 6.1 có)' : ' (route 6.1 CHƯA có)');
  });

  if (!ptlReady) {
    await step('đối tác: route 6.1 chưa có -> "Đang cập nhật" êm, không lỗi', async () => {
      await ST.open(B, base, 'dp_work');
      const t = await B.waitFor(`(document.querySelector('${screen('dp_work')}').textContent.includes('Đang cập nhật') ? 1 : 0)`, 10000);
      if (!t) throw new Error('không thấy thông báo Đang cập nhật: ' + (await B.text(screen('dp_work'))).slice(0, 200));
      await shot('doi-tac-dang-cap-nhat');
      await ST.open(B, base, 'dp_done');
      await B.waitFor(`document.querySelector('${screen('dp_done')}').textContent.includes('Đang cập nhật')`, 10000);
      await noHScroll('dang cap nhat');
      return 'êm';
    });
  } else {
    await step('đối tác: danh sách gộp, Khẩn lên đầu, nhãn nguồn, nhắc đọc trên điện thoại', async () => {
      await ST.open(B, base, 'dp_work');
      if (!(await B.waitFor(`document.querySelectorAll('[data-role="dp-list"] a').length >= 2`, 15000))) throw new Error('danh sách: ' + (await B.text(screen('dp_work'))).slice(0, 300));
      const rows = await B.ev(`[...document.querySelectorAll('[data-role="dp-list"] a')].map((a) => a.textContent)`);
      if (!/Phạm Thị Đối Tác/.test(rows[0]) || !/Khẩn/.test(rows[0])) throw new Error('ca Khẩn phải ở đầu: ' + JSON.stringify(rows));
      if (!rows.every((r) => /Đối tác/.test(r))) throw new Error('thiếu nhãn nguồn Đối tác');
      if (rows.some((r) => /Lê Văn Nội Bộ/.test(r))) throw new Error('đối tác không được thấy chỉ định nội bộ');
      if (!/Đọc trên điện thoại/.test(await B.text(screen('dp_work')))) throw new Error('thiếu dòng nhắc');
      await noHScroll('dp_work');
      await shot('doi-tac-cho-doc');
      return rows.map((r) => r.slice(0, 40)).join(' | ');
    });

    await step('đối tác: mở ca Khẩn: 2 yếu tố, lưu ý an toàn, xem ảnh toàn màn hình (canvas có ảnh)', async () => {
      await openCase('Phạm Thị Đối Tác');
      const who = await B.text('[data-role="dp-who"]');
      if (!/Phạm Thị Đối Tác/.test(who) || !/09\/08\/1979|1979/.test(who) || !/CD-/.test(who)) throw new Error('nhận diện thiếu yếu tố: ' + who);
      if (!/Dị ứng cản quang/.test(await B.text('[data-role="dp-safety"]'))) throw new Error('thiếu lưu ý an toàn');
      await noHScroll('dp_read');
      await shot('doi-tac-ca-khan');
      const sz = await openViewer();
      await shot('doi-tac-xem-anh-toan-man-hinh');
      await closeViewer();
      return 'khung ' + sz.join('x');
    });

    await step('đối tác: chọn mẫu CT, bật nguy kịch: chưa ghi chú thì ký bị chặn; chưa đối chiếu cũng bị chặn', async () => {
      if (await B.exists('[data-role="dp-template"]')) {
        const opt = await B.ev(`[...document.querySelectorAll('[data-role="dp-template"] option')].map((o) => o.value).filter(Boolean)[0] || ''`);
        if (opt) { await ST.setValue(B, '[data-role="dp-template"]', opt); await B.settle(3000); }
      }
      const d = await B.ev(`document.querySelector('[data-role="dp-desc"]').value`);
      if (!d) await ST.setValue(B, '[data-role="dp-desc"]', 'Nhu mô não thùy thái dương phải có vùng tăng tỷ trọng tự nhiên, kích thước khoảng 18 x 22 mm, phù quanh ổ.');
      await ST.setValue(B, '[data-role="dp-concl"]', 'Xuất huyết nhu mô thùy thái dương phải ~ 18 x 22 mm.');
      await B.click('[data-role="dp-sign"]');                            // chưa đối chiếu
      if (!/đối chiếu/.test((await errText()) + (await toastText() || ''))) throw new Error('phải chặn khi chưa đối chiếu: ' + await errText());
      await B.click('[data-role="dp-ident"]');
      await B.ev(`[...document.querySelectorAll('[data-role="dp-form"] input[role=switch]')][0].click()`);
      await B.waitFor("document.querySelector('[data-role=\"dp-critnote\"]')");
      await B.click('[data-role="dp-sign"]');                            // nguy kịch chưa có ghi chú
      await B.settle(2000);
      if (!/ghi đã báo cho ai/.test(await errText())) throw new Error('phải đòi ghi chú nguy kịch: ' + await errText());
      if (await B.exists('.pa-sheet')) throw new Error('không được hỏi ký khi báo cáo chưa hợp lệ');
      await shot('doi-tac-nguy-kich-can-ghi-chu');
      return 'đã chặn';
    });

    await step('đối tác: ghi chú nguy kịch, người ký lấy từ tài khoản, hỏi lại "không sửa được", ký và nộp -> mã băm', async () => {
      await ST.setValue(B, '[data-role="dp-critnote"]', 'Đã gọi BS. Nguyễn Văn A (phòng cấp cứu) lúc 14:05');
      const signer = await B.text('[data-role="dp-signer"]');
      if (!/BS\. Đọc phim CĐHA/.test(signer) || !/CCHN-CDHA-0001/.test(signer)) throw new Error('người ký/CCHN phải lấy từ tài khoản: ' + signer);
      if (await B.exists('[data-role="dp-signer"] input')) throw new Error('họ tên/CCHN không được là ô nhập');
      await B.click('[data-role="dp-sign"]');
      if (!(await B.waitFor("document.querySelector('.pa-sheet')"))) throw new Error('chưa hỏi lại trước khi ký');
      if (!/không sửa được/.test(await B.text('.pa-sheet'))) throw new Error('lời hỏi thiếu "không sửa được": ' + (await B.text('.pa-sheet')).slice(0, 200));
      await shot('doi-tac-hoi-lai-ky');
      await tap('Ký và nộp', '.pa-sheet');
      if (!(await B.waitFor("document.querySelector('[data-role=\"dp-done\"]')", 15000))) throw new Error('chưa ký được: ' + (await B.text(screen('dp_read'))).slice(0, 300) + ' | ' + (await toastText()));
      const hash = await B.text('[data-role="dp-hash"]');
      if (!/[0-9a-f]{8}…/.test(hash)) throw new Error('thiếu mã băm rút gọn: ' + hash);
      await shot('doi-tac-da-ky');
      return 'mã băm ' + hash;
    });

    await step('đối tác: ca đã ký rời "Chờ đọc", có ở "Đã đọc" (nguy kịch, mã băm); máy chủ ghi đúng người ký', async () => {
      await ST.open(B, base, 'dp_work');
      await B.waitFor(`document.querySelector('${screen('dp_work')}').textContent.includes('Trần Văn Thường')`, 15000);
      if (/Phạm Thị Đối Tác/.test(await B.text(screen('dp_work')))) throw new Error('ca đã ký vẫn ở Chờ đọc');
      await ST.open(B, base, 'dp_done');
      if (!(await B.waitFor(`document.querySelector('[data-role="dp-done-list"]')`, 15000))) throw new Error('Đã đọc trống: ' + (await B.text(screen('dp_done'))).slice(0, 200));
      const t = await B.text('[data-role="dp-done-list"]');
      if (!/Phạm Thị Đối Tác/.test(t) || !/Nguy kịch/.test(t) || !/mã [0-9a-f]{8}…/.test(t)) throw new Error('Đã đọc thiếu thông tin: ' + t);
      await noHScroll('dp_done');
      await shot('doi-tac-da-doc');
      const o = (await api('GET', `/api/imaging/ptl/orders/${(S.a = await findPtl('Phạm Thị Đối Tác'))}`)).data;
      if (o.status !== 'submitted' || !o.report?.sign_hash || o.report.radiologist_name !== 'BS. Đọc phim CĐHA Hòa Bình (mẫu)' || o.report.radiologist_license !== 'CCHN-CDHA-0001' || !o.report.critical || !/14:05/.test(o.report.critical_note)) {
        throw new Error('báo cáo trên máy chủ: ' + JSON.stringify(o.report) + ' ' + o.status);
      }
      return 'submitted, ký bởi ' + o.report.radiologist_name;
    });

    await step('đối tác: lưu nháp khi mất mạng vào hộp thư đi; ký khi mất mạng bị chặn; có mạng lại thì nháp lên máy chủ', async () => {
      await ST.open(B, base, 'dp_work');
      await B.waitFor(`document.querySelectorAll('[data-role="dp-list"] a').length >= 1`, 15000);
      await openCase('Trần Văn Thường');
      await ST.setValue(B, '[data-role="dp-desc"]', 'Nhu mô não tín hiệu bình thường trên các chuỗi T1, T2, FLAIR. Hệ thống não thất không giãn.');
      await ST.setValue(B, '[data-role="dp-concl"]', 'Chưa thấy bất thường trên MRI sọ não.');
      await B.cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      try {
        await B.click('[data-role="dp-save"]');
        const t = await B.waitFor(`(document.querySelector('[data-role="dp-saved"]')||{}).textContent`, 10000);
        if (!/Đã lưu trên máy/.test(t || '')) throw new Error('mất mạng phải xếp hàng: ' + t);
        await B.click('[data-role="dp-ident"]');
        await B.click('[data-role="dp-sign"]');
        const m = await toastText();
        if (!/Cần có mạng/.test(m || '')) throw new Error('ký khi mất mạng phải báo cần mạng: ' + m);
        if (await B.exists('.pa-sheet')) throw new Error('không được hỏi ký khi mất mạng');
        await shot('doi-tac-mat-mang');
      } finally { await B.cdp('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); }
      S.b = await findPtl('Trần Văn Thường');
      let got = null;
      for (let i = 0; i < 30 && !got; i++) {
        const o = (await api('GET', `/api/imaging/ptl/orders/${S.b}`)).data;
        if (/Hệ thống não thất không giãn/.test(o.report?.description || o.description || '')) got = o;
        else await sleep(1000);
      }
      if (!got) throw new Error('nháp chưa lên máy chủ sau khi có mạng lại');
      return 'nháp đã gửi lại';
    });
  }

  // ---------- nội bộ ----------
  await step('bacsi_kv1: đổi từ app Bác sĩ sang Đọc phim', async () => {
    await ST.login(B, base, login, 'bacsi_kv1');
    if (!/Bác sĩ/.test(await B.text('.st-appbar'))) throw new Error('app mặc định phải là Bác sĩ: ' + await B.text('.st-appbar'));
    await B.click('.st-appbar');
    await B.waitFor("document.querySelector('.pa-sheet')");
    await tap('Đọc phim', '.pa-sheet');
    if (!(await B.waitFor(`document.querySelector('${screen('dp_work')}')`, 15000))) throw new Error('không vào dp_work');
    if (!/Đọc phim/.test(await B.text('.st-appbar'))) throw new Error('thanh app: ' + await B.text('.st-appbar'));
    return 'ok';
  });

  await step('nội bộ: chỉ thấy chỉ định nội bộ; ca đã gửi đối tác bị lọc', async () => {
    await ST.open(B, base, 'dp_work');
    if (!(await B.waitFor(`document.querySelectorAll('[data-role="dp-list"] a').length >= 1`, 15000))) throw new Error('danh sách trống: ' + (await B.text(screen('dp_work'))).slice(0, 300));
    const rows = await B.ev(`[...document.querySelectorAll('[data-role="dp-list"] a')].map((a) => a.textContent)`);
    if (!rows.some((r) => /Lê Văn Nội Bộ/.test(r) && /Nội bộ/.test(r))) throw new Error('thiếu ca nội bộ: ' + JSON.stringify(rows));
    if (rows.some((r) => /Phạm Thị Đối Tác|Trần Văn Thường/.test(r))) throw new Error('ca đã gửi đối tác phải bị lọc: ' + JSON.stringify(rows));
    await noHScroll('dp_work nội bộ');
    await shot('noi-bo-cho-doc');
    return rows.length + ' ca';
  });

  await step('nội bộ: mở ca, xem ảnh đính kèm, nguy kịch cần ghi chú, duyệt và ký', async () => {
    await openCase('Lê Văn Nội Bộ');
    const who = await B.text('[data-role="dp-who"]');
    if (!/Lê Văn Nội Bộ/.test(who) || !/1990/.test(who) || !/BN/.test(who)) throw new Error('nhận diện thiếu yếu tố: ' + who);
    await shot('noi-bo-ca');
    await openViewer();
    await shot('noi-bo-xem-anh');
    await closeViewer();
    if (await B.exists('[data-role="dp-template"]')) {
      const opt = await B.ev(`[...document.querySelectorAll('[data-role="dp-template"] option')].map((o) => o.value).filter(Boolean).find((v) => /ct_head/.test(v)) || ''`);
      if (opt) { await ST.setValue(B, '[data-role="dp-template"]', opt); await B.settle(3000); }
    }
    await ST.setValue(B, '[data-role="dp-desc"]', 'Nhu mô phổi hai bên không thấy nốt hay đám mờ khu trú. Không tràn dịch màng phổi. Trung thất không rộng.');
    await ST.setValue(B, '[data-role="dp-concl"]', 'Chưa thấy bất thường trên CT ngực.');
    await B.ev(`[...document.querySelectorAll('[data-role="dp-form"] input[role=switch]')][0].click()`);
    await B.waitFor("document.querySelector('[data-role=\"dp-critnote\"]')");
    await B.click('[data-role="dp-ident"]');
    await B.click('[data-role="dp-sign"]');
    await B.settle(2000);
    if (!/ghi đã báo cho ai/.test(await errText())) throw new Error('nguy kịch phải đòi ghi chú: ' + await errText());
    await shot('noi-bo-nguy-kich-ghi-chu');
    await B.ev(`[...document.querySelectorAll('[data-role="dp-form"] input[role=switch]')][0].click()`);   // tắt nguy kịch
    await B.settle(1000);
    const signer = await B.text('[data-role="dp-signer"]');
    if (!/Số chứng chỉ hành nghề/.test(signer) || /Chưa có/.test(signer)) throw new Error('thiếu CCHN trong tài khoản: ' + signer);
    await B.click('[data-role="dp-save"]');
    const sv = await B.waitFor(`(document.querySelector('[data-role="dp-saved"]')||{}).textContent`, 10000);
    if (!/Đã lưu nháp/.test(sv || '')) throw new Error('lưu nháp: ' + sv);
    await B.click('[data-role="dp-sign"]');
    if (!(await B.waitFor("document.querySelector('.pa-sheet')"))) throw new Error('chưa hỏi lại trước khi duyệt: ' + await errText());
    await tap('Duyệt và ký', '.pa-sheet');
    if (!(await B.waitFor("document.querySelector('[data-role=\"dp-done\"]')", 15000))) throw new Error('chưa duyệt được: ' + (await B.text(screen('dp_read'))).slice(0, 300));
    await shot('noi-bo-da-ky');
    const vs = (await api('GET', '/api/clinical/imaging/reports')).data.find((x) => x.full_name === 'Lê Văn Nội Bộ');
    if (!vs || vs.report_status !== 'approved') throw new Error('máy chủ chưa ghi duyệt: ' + JSON.stringify(vs));
    return 'đã duyệt #' + vs.id;
  });

  await step('nội bộ: ca rời "Chờ đọc", có ở "Đã đọc" với chữ ký rút gọn', async () => {
    await ST.open(B, base, 'dp_work');
    await B.waitFor(`document.querySelector('${screen('dp_work')}').textContent`, 10000);
    await B.settle(3000);
    if (/Lê Văn Nội Bộ/.test(await B.text(screen('dp_work')))) throw new Error('ca đã duyệt vẫn ở Chờ đọc');
    await ST.open(B, base, 'dp_done');
    if (!(await B.waitFor(`document.querySelector('[data-role="dp-done-list"]')`, 20000))) throw new Error('Đã đọc trống: ' + (await B.text(screen('dp_done'))).slice(0, 200));
    const t = await B.text('[data-role="dp-done-list"]');
    if (!/Lê Văn Nội Bộ/.test(t) || !/mã MOCK-SIG/.test(t)) throw new Error('Đã đọc thiếu thông tin: ' + t);
    await noHScroll('dp_done nội bộ');
    await shot('noi-bo-da-doc');
    return 'ok';
  });

  async function findPtl(name) {
    const ls = await ST.api(B, 'GET', '/api/imaging/ptl/orders');
    const o = (ls.data || []).find((x) => x.patient?.full_name === name);
    if (!o) throw new Error('không thấy ca của ' + name);
    return o.id;
  }
};
