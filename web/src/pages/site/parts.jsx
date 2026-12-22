// Các tab của trang soạn trang web phòng khám (site_editor). Mỗi tab nhận { c (nội dung đang soạn), set (cập nhật), r (dữ liệu máy chủ) }.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { readAsDataUrl } from '../../lib/form.js';
import { useAction } from '../../lib/hooks.js';
import { money, dmy } from '../../lib/format.js';
import { Button, Card, Field, FormGrid, Select, Table, Tag, Empty, confirmBox, promptBox, toast } from '../../ui/index.js';

export const DAYS = [[1, 'Thứ 2'], [2, 'Thứ 3'], [3, 'Thứ 4'], [4, 'Thứ 5'], [5, 'Thứ 6'], [6, 'Thứ 7'], [7, 'Chủ nhật']];
export const mediaSrc = (id) => `/api/site/media/${id}`;
const kb = (n) => Math.max(1, Math.round(n / 1024)) + ' KB';
// Đường dẫn (slug): chữ thường không dấu, số, gạch nối. Cùng quy tắc với md.slugify của máy chủ (máy chủ vẫn chuẩn hóa lại khi lưu).
export const slugify = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/g, '');
const Count = ({ v, max }) => <span className={'se-count' + (String(v || '').length >= max ? ' full' : '')} aria-live="off">{String(v || '').length}/{max}</span>;
function SlugField({ prefix, value, onChange, hint }) {
  return (
    <Field label="Đường dẫn (slug)" hint={hint || 'Chữ thường không dấu, số và gạch nối. Để trống thì tự sinh từ tên khi lưu. Đổi đường dẫn thì địa chỉ cũ tự chuyển sang địa chỉ mới.'}>
      <div className="se-slug"><span className="muted">{prefix}</span><input value={value || ''} maxLength={60} placeholder="tự sinh khi lưu" data-f="slug" onChange={(e) => onChange(e.target.value)} onBlur={(e) => onChange(slugify(e.target.value))} /></div>
    </Field>
  );
}
function MetaFields({ m, onChange }) {
  return (
    <FormGrid>
      <Field label="Tiêu đề cho máy tìm kiếm" hint="Tối đa 70 ký tự. Để trống thì dùng tên."><input value={m.meta_title || ''} maxLength={70} onChange={(e) => onChange({ meta_title: e.target.value })} data-f="meta-title" /> <Count v={m.meta_title} max={70} /></Field>
      <Field label="Mô tả cho máy tìm kiếm" hint="Tối đa 160 ký tự"><input value={m.meta_desc || ''} maxLength={160} onChange={(e) => onChange({ meta_desc: e.target.value })} data-f="meta-desc" /> <Count v={m.meta_desc} max={160} /></Field>
    </FormGrid>
  );
}

// ---- Chọn ảnh từ thư viện (ô chọn + ảnh nhỏ)
function MediaPick({ media, value, onChange, label, kinds }) {
  const list = media.filter((m) => !kinds || kinds.includes(m.kind));
  return (
    <Field label={label}>
      <div className="se-pick">
        <Select value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
          options={[['', '(không dùng)'], ...list.map((m) => [m.id, `${m.name || 'ảnh'} (#${m.id})`])]} />
        {value ? <img className="se-thumb" src={mediaSrc(value)} alt="" /> : null}
      </div>
    </Field>
  );
}

export function InfoTab({ c, set, r }) {
  const gallery = new Set(c.gallery);
  const toggle = (id) => set({ gallery: gallery.has(id) ? c.gallery.filter((x) => x !== id) : [...c.gallery, id].slice(0, r.limits.max_gallery) });
  return (
    <>
      <Card title="Thông tin chung">
        <FormGrid>
          <Field label="Tên hiển thị của phòng khám" hint="Tối đa 80 ký tự"><input value={c.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} data-f="name" /></Field>
          <Field label="Câu giới thiệu ngắn" hint="Hiện dưới tên và trong kết quả tìm kiếm (tối đa 160 ký tự)"><input value={c.tagline} maxLength={160} onChange={(e) => set({ tagline: e.target.value })} data-f="tagline" /></Field>
          <Field label="Email phòng khám (không bắt buộc)" hint="Dùng email chung của phòng khám, không dùng email cá nhân của nhân viên"><input type="email" value={c.contact_email} maxLength={120} onChange={(e) => set({ contact_email: e.target.value })} /></Field>
          <label className="inline"><input type="checkbox" checked={c.booking} onChange={(e) => set({ booking: e.target.checked })} /> Hiện nút “Đặt lịch khám” (đặt lịch online)</label>
        </FormGrid>
        <Field label="Giới thiệu" hint="Viết trung tính: ai, ở đâu, làm gì. Cách dòng trống để tách đoạn (tối đa 3000 ký tự)">
          <textarea rows={6} value={c.about} maxLength={3000} onChange={(e) => set({ about: e.target.value })} data-f="about" />
        </Field>
        <p className="muted">Nên tránh các cụm như “tốt nhất”, “số 1”, “hàng đầu”, “cam kết khỏi bệnh”. Máy chủ sẽ nhắc khi bạn lưu.</p>
      </Card>
      <Card title="Ảnh trên trang">
        <FormGrid>
          <MediaPick media={r.media} value={c.logo} onChange={(v) => set({ logo: v })} label="Logo (hiện ở đầu trang)" />
          <MediaPick media={r.media} value={c.cover} onChange={(v) => set({ cover: v })} label="Ảnh bìa (nền phần đầu trang chủ)" />
        </FormGrid>
        <h4>Hình ảnh phòng khám (tối đa {r.limits.max_gallery} ảnh)</h4>
        {r.media.length === 0 ? <Empty text="Chưa có ảnh. Tải ảnh ở thẻ “Ảnh”." /> : (
          <div className="se-gal">
            {r.media.map((m) => (
              <label key={m.id} className={'se-gal-i' + (gallery.has(m.id) ? ' on' : '')}>
                <img src={mediaSrc(m.id)} alt={m.alt || m.name || ''} />
                <span><input type="checkbox" checked={gallery.has(m.id)} onChange={() => toggle(m.id)} /> {m.name || 'ảnh'}</span>
              </label>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}

export function BranchesTab({ c, set, r }) {
  const get = (id) => c.branches.find((b) => b.id === id) || { id, show: true, hours: [], note: '' };
  const put = (id, patch) => {
    const cur = get(id), next = { ...cur, ...patch };
    set({ branches: c.branches.some((b) => b.id === id) ? c.branches.map((b) => (b.id === id ? next : b)) : [...c.branches, next] });
  };
  return (
    <>
      <p className="muted">Địa chỉ và số điện thoại của chi nhánh lấy từ phần <b>Chi nhánh</b> trong Quản trị. Ở đây chỉ chọn chi nhánh nào hiện và nhập giờ làm việc.</p>
      {r.options.branches.map((b) => {
        const s = get(b.id);
        const setRow = (i, patch) => put(b.id, { hours: s.hours.map((h, j) => (j === i ? { ...h, ...patch } : h)) });
        return (
          <Card key={b.id} title={b.name} data-branch={b.id}>
            <p className="muted">{b.address || 'Chưa có địa chỉ'} · {b.phone || 'Chưa có số điện thoại'}</p>
            <label className="inline"><input type="checkbox" checked={s.show} onChange={(e) => put(b.id, { show: e.target.checked })} /> Hiện chi nhánh này trên trang web</label>
            <h4>Giờ làm việc</h4>
            {s.hours.length === 0 && <p className="muted">Chưa nhập giờ làm việc.</p>}
            {s.hours.map((h, i) => (
              <div key={i} className="se-hrow">
                <Select aria-label="Từ ngày" value={h.from_day} onChange={(e) => { const v = Number(e.target.value); setRow(i, { from_day: v, to_day: Math.max(v, h.to_day) }); }} options={DAYS} />
                <span>đến</span>
                <Select aria-label="Đến ngày" value={h.to_day} onChange={(e) => setRow(i, { to_day: Number(e.target.value) })} options={DAYS.filter(([d]) => d >= h.from_day)} />
                <input aria-label="Giờ mở cửa" type="time" value={h.open} onChange={(e) => setRow(i, { open: e.target.value })} />
                <span>-</span>
                <input aria-label="Giờ đóng cửa" type="time" value={h.close} onChange={(e) => setRow(i, { close: e.target.value })} />
                <Button iconOnly icon="trash" title="Xóa dòng giờ" onClick={() => put(b.id, { hours: s.hours.filter((_, j) => j !== i) })} />
              </div>
            ))}
            <Button icon="plus" onClick={() => put(b.id, { hours: [...s.hours, { from_day: 1, to_day: 5, open: '07:30', close: '17:00' }] })}>Thêm dòng giờ</Button>
            <Field label="Ghi chú (ví dụ: nghỉ lễ, có trực cấp cứu)"><input value={s.note} maxLength={200} onChange={(e) => put(b.id, { note: e.target.value })} /></Field>
          </Card>
        );
      })}
    </>
  );
}

export function ServicesTab({ c, set, r }) {
  const [q, setQ] = useState('');
  const smeta = c.services.meta || {};
  const upd = (s, patch) => set({ services: { ...c.services, meta: { ...smeta, [s.id]: { slug: '', old: [], meta_title: '', meta_desc: '', intro: '', ...smeta[s.id], ...patch } } } });
  const hideCat = new Set(c.services.hide_categories), hideId = new Set(c.services.hide_ids);
  const flip = (setx, v) => { const n = new Set(setx); if (n.has(v)) n.delete(v); else n.add(v); return [...n]; };
  const rows = r.options.services.filter((s) => !q.trim() || s.name.toLowerCase().includes(q.trim().toLowerCase()));
  const shown = r.options.services.filter((s) => !hideCat.has(s.category || 'other') && !hideId.has(s.id)).length;
  return (
    <Card title="Dịch vụ và giá hiện trên trang">
      <p className="muted">Giá lấy từ <b>bảng giá dịch vụ đang dùng</b> của phòng khám, luôn đúng với giá hiện tại. Muốn đổi giá, sửa ở trang Dịch vụ và giá. Ở đây chỉ chọn nhóm hoặc dịch vụ nào không hiện công khai. Đang hiện {shown}/{r.options.services.length} dịch vụ.</p>
      <h4>Nhóm</h4>
      <div className="se-chips">
        {r.options.categories.map((g) => (
          <label key={g.key} className="inline"><input type="checkbox" checked={!hideCat.has(g.key)} onChange={() => set({ services: { ...c.services, hide_categories: flip(hideCat, g.key) } })} /> {g.label}</label>
        ))}
      </div>
      <h4>Từng dịch vụ</h4>
      <Field label="Tìm dịch vụ"><input type="search" value={q} onChange={(e) => setQ(e.target.value)} /></Field>
      <Table rows={rows.slice(0, 300)} empty="Không có dịch vụ" columns={[
        { key: 'show', label: 'Hiện', render: (s) => <input type="checkbox" aria-label={'Hiện ' + s.name} checked={!hideCat.has(s.category || 'other') && !hideId.has(s.id)} disabled={hideCat.has(s.category || 'other')}
          onChange={() => set({ services: { ...c.services, hide_ids: flip(hideId, s.id) } })} /> },
        { key: 'name', label: 'Dịch vụ' }, { key: 'category_label', label: 'Nhóm' }, { key: 'price', label: 'Giá', num: true, render: (s) => money(s.price) },
        { key: 'page', label: 'Trang riêng', render: (s) => {
          if (hideCat.has(s.category || 'other') || hideId.has(s.id)) return <span className="muted">Đang ẩn</span>;
          const m = smeta[s.id] || {};
          return (
            <details className="se-det" data-service={s.id}><summary>/dich-vu/{m.slug || '(tự sinh)'}</summary>
              <SlugField prefix="/dich-vu/" value={m.slug} onChange={(v) => upd(s, { slug: v })} />
              <Field label="Giới thiệu dịch vụ (Markdown, tối đa 1500 ký tự)" hint="Mô tả trung thực. Nội dung này có thể được xem là quảng cáo dịch vụ khám chữa bệnh."><textarea rows={3} maxLength={1500} value={m.intro || ''} onChange={(e) => upd(s, { intro: e.target.value })} data-f="intro" /></Field>
              <MetaFields m={m} onChange={(p) => upd(s, p)} />
            </details>
          );
        } },
      ]} />
      {rows.length > 300 && <p className="muted">Chỉ hiện 300 dịch vụ đầu. Dùng ô tìm để lọc.</p>}
    </Card>
  );
}

export function PeopleTab({ c, set, r }) {
  const by = new Map(c.people.map((p) => [p.user_id, p]));
  const put = (u, patch) => {
    const cur = by.get(u.user_id) || { user_id: u.user_id, show: false, title: '', specialty: '', bio: '', photo: null, photo_consent: false, photo_consent_ref: '', photo_consent_by: '', photo_consent_at: '', slug: '', old: [], meta_title: '', meta_desc: '' };
    const next = { ...cur, ...patch };
    set({ people: by.has(u.user_id) ? c.people.map((p) => (p.user_id === u.user_id ? next : p)) : [...c.people, next] });
  };
  return (
    <Card title="Người hành nghề hiện trên trang">
      <p className="muted">Chỉ hiện họ tên, chức danh, chuyên khoa, số giấy phép hành nghề, cơ sở và lịch làm việc. <b>Không hiện</b> số điện thoại, email hay tên đăng nhập của nhân viên. Lịch làm việc lấy từ lịch khám của bác sĩ. Ảnh chỉ hiện khi người đó đã đồng ý.</p>
      {r.options.people.length === 0 && <Empty text="Chưa có người hành nghề (bác sĩ, dược sĩ, điều dưỡng, kỹ thuật viên hoặc người có số giấy phép)." />}
      {r.options.people.map((u) => {
        const p = by.get(u.user_id), on = !!p?.show;
        return (
          <div key={u.user_id} className={'se-person' + (on ? ' on' : '')} data-user={u.user_id}>
            <label className="inline"><input type="checkbox" checked={on} onChange={(e) => put(u, { show: e.target.checked })} /> <b>{u.full_name}</b>
              <span className="muted"> · {u.default_title || 'Nhân viên'} · {u.license_no ? 'GPHN ' + u.license_no : <Tag tone="warn">Chưa có số giấy phép hành nghề</Tag>}</span></label>
            {on && (
              <div className="se-person-f">
                <FormGrid>
                  <Field label="Chức danh hiển thị" hint={u.default_title ? `Để trống thì hiện “${u.default_title}”` : ''}><input value={p.title} maxLength={60} onChange={(e) => put(u, { title: e.target.value })} /></Field>
                  <Field label="Chuyên khoa"><input value={p.specialty} maxLength={80} onChange={(e) => put(u, { specialty: e.target.value })} /></Field>
                </FormGrid>
                <Field label="Giới thiệu ngắn (tối đa 500 ký tự)"><textarea rows={2} value={p.bio} maxLength={500} onChange={(e) => put(u, { bio: e.target.value })} /></Field>
                <SlugField prefix="/bac-si/" value={p.slug} onChange={(v) => put(u, { slug: v })} />
                <MetaFields m={p} onChange={(patch) => put(u, patch)} />
                <FormGrid>
                  <MediaPick media={r.media} value={p.photo} onChange={(v) => put(u, { photo: v })} label="Ảnh (không bắt buộc)" />
                  <label className="inline"><input type="checkbox" checked={p.photo_consent} onChange={(e) => put(u, e.target.checked ? { photo_consent: true } : { photo_consent: false, photo_consent_ref: '', photo_consent_by: '', photo_consent_at: '' })} /> Người này đã đồng ý cho đăng ảnh lên trang web</label>
                </FormGrid>
                {p.photo_consent && (
                  <div data-consent={u.user_id}>
                    <Field label="Số / ghi chú văn bản đồng ý (không bắt buộc)" hint="Ví dụ: số phiếu đồng ý đã ký, ngày ký. Không ghi số CCCD hay thông tin sức khỏe."><input name="photo_consent_ref" value={p.photo_consent_ref || ''} maxLength={120} onChange={(e) => put(u, { photo_consent_ref: e.target.value })} /></Field>
                    <p className="muted se-consent-by">{p.photo_consent_by && p.photo_consent_at
                      ? `Đã ghi nhận đồng ý bởi ${p.photo_consent_by} lúc ${String(p.photo_consent_at).slice(0, 16).replace('T', ' ')}`
                      : 'Chưa ghi nhận người xác nhận: bấm Lưu nháp để ghi ai và lúc nào bật đồng ý (đồng ý bật từ trước khi có tính năng này cũng cần tắt rồi bật lại).'}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </Card>
  );
}

export function MediaTab({ r, reload, onDeleted }) {
  const [kind, setKind] = useState('other');
  const [alt, setAlt] = useState('');
  const [upload, busy] = useAction(async (file) => {
    if (!file) throw new Error('Chưa chọn ảnh');
    if (file.size > r.limits.max_image_bytes) throw new Error(`Ảnh quá lớn (tối đa ${kb(r.limits.max_image_bytes)}). Hãy thu nhỏ ảnh rồi tải lại.`);
    return api('/api/site/media', 'POST', { kind, alt, name: file.name.replace(/\.[^.]+$/, ''), data_url: await readAsDataUrl(file) });
  }, { ok: 'Đã tải ảnh', after: () => { setAlt(''); return reload(); } });
  const [del] = useAction(async (m) => {
    if (!(await confirmBox(`Xóa ảnh “${m.name || m.id}”?`, { danger: true }))) return undefined;
    const res = await api('/api/site/media/' + m.id, 'DELETE');
    onDeleted(m.id, res);
    return res;
  }, { ok: 'Đã xóa ảnh', after: reload });
  const rename = async (m) => {
    const v = await promptBox('Mô tả ảnh (cho người khiếm thị và máy tìm kiếm)', { value: m.alt || '' });
    if (v == null) return;
    await api('/api/site/media/' + m.id, 'PUT', { alt: v }); toast('Đã lưu mô tả'); reload();
  };
  return (
    <>
      <Card title="Tải ảnh lên">
        <p className="muted">Ảnh PNG, JPEG hoặc WebP, tối đa {kb(r.limits.max_image_bytes)}. Tối đa {r.limits.max_media} ảnh (đang có {r.media.length}). Không đăng ảnh người bệnh. Ảnh nhân viên chỉ đăng khi người đó đã đồng ý (đánh dấu ở tab Người hành nghề).</p>
        <FormGrid>
          <Field label="Loại"><Select value={kind} onChange={(e) => setKind(e.target.value)} options={[['logo', 'Logo'], ['cover', 'Ảnh bìa'], ['photo', 'Ảnh người hành nghề'], ['other', 'Ảnh khác']]} /></Field>
          <Field label="Mô tả ảnh"><input value={alt} maxLength={160} onChange={(e) => setAlt(e.target.value)} placeholder="Ví dụ: Mặt tiền phòng khám" /></Field>
          <Field label="Chọn tệp ảnh"><input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} data-f="upload"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f); }} /></Field>
        </FormGrid>
      </Card>
      <Card title={`Thư viện ảnh (${r.media.length})`}>
        {r.media.length === 0 ? <Empty text="Chưa có ảnh" /> : (
          <div className="se-gal">
            {r.media.map((m) => (
              <div key={m.id} className="se-gal-i" data-media={m.id}>
                <img src={mediaSrc(m.id)} alt={m.alt || m.name || ''} />
                <span>{m.name || 'ảnh'} · {kb(m.size)}</span>
                <span className="muted">{m.alt || 'Chưa có mô tả'}</span>
                <span><Button onClick={() => rename(m)}>Sửa mô tả</Button> <Button variant="danger" icon="trash" onClick={() => del(m)}>Xóa</Button></span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}

export function NewsTab({ c, set, r }) {
  const n = c.news;
  const put = (patch) => set({ news: { ...n, ...patch } });
  const item = (i, patch) => put({ items: n.items.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  return (
    <Card title="Tin và ưu đãi">
      <div className="se-legal" role="note" data-legal="news">
        <b>Lưu ý pháp lý:</b> nội dung quảng cáo dịch vụ khám chữa bệnh phải được cơ quan y tế xác nhận trước khi đăng (Luật Quảng cáo, Nghị định 181/2013/NĐ-CP, Thông tư 09/2015/TT-BYT; cần luật sư kiểm lại văn bản thay thế mới nhất).
        Khối này <b>chỉ xuất bản khi đã nhập số và ngày giấy xác nhận</b>. Tránh các từ “tốt nhất”, “số 1”, “hàng đầu”, “cam kết khỏi bệnh”, “không tái phát”. Không đăng hình ảnh hay lời cảm ơn của người bệnh.
      </div>
      <label className="inline"><input type="checkbox" checked={n.enabled} onChange={(e) => put({ enabled: e.target.checked })} data-f="news-on" /> Hiện khối tin và ưu đãi trên trang web</label>
      <FormGrid>
        <Field label="Số giấy xác nhận nội dung quảng cáo"><input value={n.ad_cert_no} maxLength={60} onChange={(e) => put({ ad_cert_no: e.target.value })} data-f="cert-no" /></Field>
        <Field label="Ngày giấy xác nhận"><input type="date" value={n.ad_cert_date} onChange={(e) => put({ ad_cert_date: e.target.value })} data-f="cert-date" /></Field>
      </FormGrid>
      <h4>Các tin (tối đa {r.limits.max_news_items})</h4>
      <p className="muted">Mỗi tin có trang riêng /tin/đường-dẫn. Nội dung viết bằng Markdown: <code>## Tiêu đề nhỏ</code>, <code>**đậm**</code>, <code>- mục danh sách</code>, <code>[chữ](https://…)</code>. Ảnh của tin chọn ở ô bên dưới, không chèn ảnh vào nội dung.</p>
      {n.items.map((it, i) => (
        <div key={it.id ?? 'new' + i} className="se-news" data-news={i}>
          <FormGrid>
            <Field label="Tiêu đề"><input value={it.title} maxLength={120} onChange={(e) => item(i, { title: e.target.value })} /></Field>
            <Field label="Ngày"><input type="date" value={it.date} onChange={(e) => item(i, { date: e.target.value })} /></Field>
            <MediaPick media={r.media} value={it.image} onChange={(v) => item(i, { image: v })} label="Ảnh của tin (không bắt buộc)" />
          </FormGrid>
          <Field label="Nội dung (Markdown, tối đa 5000 ký tự)"><textarea rows={5} value={it.body} maxLength={5000} onChange={(e) => item(i, { body: e.target.value })} /> <Count v={it.body} max={5000} /></Field>
          <SlugField prefix="/tin/" value={it.slug} onChange={(v) => item(i, { slug: v })} />
          <MetaFields m={it} onChange={(patch) => item(i, patch)} />
          <Button icon="trash" onClick={() => put({ items: n.items.filter((_, j) => j !== i) })}>Xóa tin này</Button>
        </div>
      ))}
      {n.items.length < r.limits.max_news_items && <Button icon="plus" onClick={() => put({ items: [...n.items, { id: null, title: '', body: '', date: new Date().toLocaleDateString('sv-SE'), image: null, slug: '', old: [], meta_title: '', meta_desc: '' }] })}>Thêm tin</Button>}
    </Card>
  );
}

const SEO_PAGES = [['', 'Trang chủ'], ['dich-vu', 'Dịch vụ và bảng giá'], ['bac-si', 'Người hành nghề'], ['tin', 'Tin và ưu đãi'], ['lien-he', 'Liên hệ và giờ làm việc']];

// Xem trước kết quả tìm kiếm: tiêu đề / đường dẫn / mô tả như máy tìm kiếm hiển thị (cắt theo độ dài thường gặp).
export function Serp({ title, url, desc }) {
  const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
  return (
    <div className="se-serp" data-serp aria-label="Xem trước kết quả tìm kiếm">
      <div className="se-serp-url">{url}</div>
      <div className="se-serp-title">{cut(title, 60)}</div>
      <div className="se-serp-desc">{cut(desc, 160) || <span className="muted">(chưa có mô tả: máy tìm kiếm tự lấy một đoạn trên trang)</span>}</div>
    </div>
  );
}

export function SeoTab({ c, set, r }) {
  const [sameAs, setSameAs] = useState((c.same_as || []).join('\n'));
  const origin = typeof location === 'undefined' ? '' : location.origin;
  const put = (k, patch) => set({ seo: { ...c.seo, [k]: { ...c.seo[k], ...patch } } });
  const defaultTitle = (k) => (k ? `${SEO_PAGES.find(([x]) => x === k)[1]} - ${c.name}` : c.name);
  const defaultDesc = (k) => (k ? '' : c.tagline || c.about.replace(/\s+/g, ' ').slice(0, 160));
  return (
    <>
      <div className="se-legal" role="note" data-legal="seo">
        <b>Lưu ý:</b> tiêu đề và mô tả hiện công khai trên kết quả tìm kiếm nên cũng là nội dung quảng cáo dịch vụ khám chữa bệnh. Viết đúng sự thật, không dùng các từ “tốt nhất”, “số 1”, “hàng đầu”, “cam kết khỏi bệnh”; cần giấy xác nhận nội dung quảng cáo khi thuộc diện phải xác nhận.
      </div>
      {SEO_PAGES.map(([k, label]) => {
        const s = c.seo[k];
        return (
          <Card key={k || 'home'} title={label} data-seo={k || 'home'}>
            <FormGrid>
              <Field label="Tiêu đề trên Google" hint="Tối đa 70 ký tự"><input value={s.title} maxLength={70} onChange={(e) => put(k, { title: e.target.value })} data-f="seo-title" /> <Count v={s.title} max={70} /></Field>
              <Field label="Mô tả" hint="Tối đa 160 ký tự"><textarea rows={2} value={s.description} maxLength={160} onChange={(e) => put(k, { description: e.target.value })} data-f="seo-desc" /> <Count v={s.description} max={160} /></Field>
              <MediaPick media={r.media} value={s.image} onChange={(v) => put(k, { image: v })} label="Ảnh khi chia sẻ (Zalo, Facebook)" />
              <label className="inline"><input type="checkbox" checked={s.noindex} onChange={(e) => put(k, { noindex: e.target.checked })} data-f="seo-noindex" /> Không cho máy tìm kiếm hiện trang này (noindex)</label>
            </FormGrid>
            <Serp title={s.title || defaultTitle(k)} url={`${origin}${r.public_path || '/pk/…'}${k ? '/' + k : ''}`} desc={s.description || defaultDesc(k)} />
            {s.noindex && <p className="muted">Trang này (và các trang con của nó) sẽ có thẻ noindex và không nằm trong sitemap.</p>}
          </Card>
        );
      })}
      <Card title="Công cụ cho chủ trang">
        <FormGrid>
          <Field label="Mã xác minh Google Search Console" hint="Dán mã trong thẻ google-site-verification (hoặc cả thẻ meta). Chỉ gắn vào trang chủ.">
            <input value={c.google_verify} maxLength={300} onChange={(e) => set({ google_verify: e.target.value })} data-f="google-verify" placeholder="ví dụ: aBcD1234_-xYzAbCdEfGh" />
          </Field>
          <Field label="Trang mạng xã hội của phòng khám (mỗi dòng một địa chỉ https://, tối đa 5)" hint="Hiện trong dữ liệu có cấu trúc (sameAs) để máy tìm kiếm nhận ra cùng một phòng khám">
            <textarea rows={3} value={sameAs} onChange={(e) => { setSameAs(e.target.value); set({ same_as: e.target.value.split('\n').map((x) => x.trim()).filter(Boolean) }); }} data-f="same-as" />
          </Field>
        </FormGrid>
      </Card>
    </>
  );
}
// Xem trước: dữ liệu công khai dựng từ BẢN NHÁP đã lưu (GET /api/site/preview), vẽ gọn theo từng trang.
export function PreviewTab({ data, dirty, onSave }) {
  const [pg, setPg] = useState('');
  if (!data) return null;
  const c = data.clinic;
  const pages = [['', 'Trang chủ'], ['dich-vu', `Dịch vụ (${data.services.reduce((a, g) => a + g.items.length, 0)})`], ['bac-si', `Người hành nghề (${data.people.length})`], ['lien-he', `Liên hệ (${data.branches.length})`]];
  return (
    <Card title="Xem trước (bản nháp đã lưu)">
      {dirty && <div className="card warn inline" role="status">Bạn có thay đổi chưa lưu. <Button onClick={onSave}>Lưu nháp để xem bản mới</Button></div>}
      <div className="se-pv-nav" role="tablist">{pages.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={pg === k} className={pg === k ? 'on' : undefined} onClick={() => setPg(k)}>{l}</button>)}</div>
      <div className="se-pv" data-pv={pg || 'home'}>
        {pg === '' && (
          <>
            <div className="se-pv-hero" style={c.cover ? { backgroundImage: `linear-gradient(rgba(10,40,30,.55),rgba(10,40,30,.55)), url("${mediaSrc(Number(c.cover.id))}")`, color: '#fff' } : undefined}>
              {c.logo && <img className="se-pv-logo" src={mediaSrc(c.logo.id)} alt={c.logo.alt || ''} />}
              <h2>{c.name}</h2>{c.tagline && <p>{c.tagline}</p>}
              {c.booking_enabled ? <span className="tag ok">Có nút Đặt lịch khám</span> : <span className="tag">Không có nút Đặt lịch</span>}
            </div>
            {c.about && <section><h3>Giới thiệu</h3><p style={{ whiteSpace: 'pre-line' }}>{c.about}</p></section>}
            {c.gallery.length > 0 && <section><h3>Hình ảnh</h3><div className="se-gal">{c.gallery.map((g) => <img key={g.id} src={mediaSrc(g.id)} alt={g.alt || ''} />)}</div></section>}
            {data.news ? (
              <section><h3>Tin và ưu đãi</h3>{data.news.items.map((x, i) => <p key={i}><b>{x.title}</b> {x.date && <span className="muted">({dmy(x.date)})</span>}<br />{x.excerpt}{x.slug ? <span className="muted"> (/tin/{x.slug})</span> : null}</p>)}
                <p className="muted">Số giấy xác nhận: {data.news.ad_cert_no || '(thiếu)'}</p></section>
            ) : <section><p className="muted">Khối tin và ưu đãi: đang không hiện.</p></section>}
          </>
        )}
        {pg === 'dich-vu' && (data.services.length === 0 ? <p className="muted">Chưa có dịch vụ nào hiện (trang Dịch vụ sẽ không có).</p>
          : data.services.map((g) => <section key={g.key}><h3>{g.label}</h3><ul>{g.items.map((s) => <li key={s.id}>{s.name} <b>{money(s.price)}</b>{s.slug ? <span className="muted"> (/dich-vu/{s.slug})</span> : null}</li>)}</ul></section>))}
        {pg === 'bac-si' && (data.people.length === 0 ? <p className="muted">Chưa chọn người hành nghề nào (trang này sẽ không có).</p>
          : data.people.map((p) => (
            <section key={p.id}><h3>{p.full_name}{p.slug ? <span className="muted"> (/bac-si/{p.slug})</span> : null}</h3><p>{[p.title, p.specialty].filter(Boolean).join(' - ')}<br />GPHN: {p.license_no || <Tag tone="warn">chưa có</Tag>}{p.branch ? ` · ${p.branch.name}` : ''}{p.photo ? ' · có ảnh' : ''}</p>
              {p.hours.length > 0 && <ul>{p.hours.map((h) => <li key={h}>{h}</li>)}</ul>}</section>
          )))}
        {pg === 'lien-he' && (data.branches.length === 0 ? <p className="muted">Chưa chọn chi nhánh nào (trang này sẽ không có).</p>
          : data.branches.map((b) => <section key={b.id}><h3>{b.name}</h3><p>{b.address || 'Chưa có địa chỉ'} · {b.phone || 'Chưa có SĐT'}</p>
            {b.hours.length ? <ul>{b.hours.map((h, i) => <li key={i}>{h.label}: {h.open} - {h.close}</li>)}</ul> : <p className="muted">Chưa nhập giờ làm việc</p>}</section>))}
      </div>
    </Card>
  );
}
