// Màn hình TV hàng chờ (TD-25). Công khai, KHÔNG hiện tên đầy đủ: mặc định chỉ số thứ tự; bố cục "initials" hiện Nguyễn V. A.
// Hỏi máy chủ mỗi giây (lõi chưa có WebSocket); mất mạng thì giữ dữ liệu gần nhất và thử lại, có mạng lại tự đồng bộ.
// Dùng: /modules/queue_tv.html?layout=MÃ_BỐ_CỤC&clinic=MÃ_PHÒNG_KHÁM&room=P1
(() => {
  const P = new URLSearchParams(location.search), layout = P.get('layout') || '', room = P.get('room') || '', clinic = P.get('clinic') || localStorage.getItem('clinic') || '';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KEY = 'tv.last.' + layout + room + clinic;
  let lastId = 0, failures = 0, first = true, sound = null;
  const qs = () => { const q = new URLSearchParams(); if (layout) q.set('layout', layout); if (room) q.set('room', room); if (clinic) q.set('clinic', clinic); return q.toString(); };
  const beep = () => { try { sound ??= new (window.AudioContext || window.webkitAudioContext)(); const o = sound.createOscillator(), g = sound.createGain(); o.connect(g); g.connect(sound.destination); o.frequency.value = 880; g.gain.value = .15; o.start(); o.stop(sound.currentTime + .25); } catch { /* chưa được phép phát âm thanh */ } };
  function draw(d, stale) {
    $('clinic').textContent = d.clinic || 'Phòng khám';
    $('off').style.display = stale ? 'block' : 'none';
    const hot = d.latest_call && d.latest_call.id !== lastId && !first ? d.latest_call.room : null;
    if (d.latest_call) { if (!first && d.latest_call.id !== lastId) beep(); lastId = d.latest_call.id; }
    first = false;
    $('grid').style.display = d.idle && d.layout?.video_url ? 'none' : 'grid';
    $('idle').style.display = d.idle && d.layout?.video_url ? 'flex' : 'none';
    const v = $('vid'); if (d.idle && d.layout?.video_url) { if (!v.src.endsWith(d.layout.video_url)) v.src = d.layout.video_url; v.play().catch(() => {}); } else v.pause();
    const who = (x) => `${esc(x.display_no)}${x.name ? `<div class="nm">${esc(x.name)}</div>` : ''}`;
    $('grid').innerHTML = (d.rooms.length ? d.rooms : []).map(r => `<section class="room ${hot === r.room ? 'hot' : ''}"><h2><span>Phòng ${esc(r.room)}</span><small>${esc(r.doctor || '')}</small></h2>
      ${r.calling.length ? `<div class="now">${r.calling.map(who).join(' · ')}</div>` : `<div class="now none">${r.examining.length ? 'Đang khám: ' + esc(r.examining.map(x => x.display_no).join(', ')) : '—'}</div>`}
      <div class="nx"><b>Tiếp theo</b>${r.next.length ? r.next.map(x => esc(x.display_no) + (x.name ? ' (' + esc(x.name) + ')' : '')).join(' · ') : '—'}</div></section>`).join('');
    const m = d.layout?.marquee; $('foot').hidden = !m; $('mq').textContent = m || '';
  }
  async function tick() {
    try {
      const r = await fetch('/api/public/reception/display?' + qs(), { cache: 'no-store', headers: clinic ? { 'X-Clinic': clinic } : {} });
      if (!r.ok) throw new Error(r.status);
      const d = await r.json(); failures = 0; try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* đầy bộ nhớ */ } draw(d, false);
    } catch { failures++; try { const c = JSON.parse(localStorage.getItem(KEY) || 'null'); if (c) draw(c, true); else $('off').style.display = 'block'; } catch { $('off').style.display = 'block'; } }
    setTimeout(tick, failures ? Math.min(10000, 1000 * (failures + 1)) : 1000);
  }
  setInterval(() => { $('clock').textContent = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }); }, 1000);
  document.addEventListener('click', () => { document.documentElement.requestFullscreen?.().catch(() => {}); }, { once: true });
  tick();
})();
