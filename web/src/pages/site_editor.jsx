// Soạn trang web công khai của phòng khám (/pk/<MÃ>). Quyền site.manage (máy chủ chặn thật). Máy tính.
// Thẻ SEO và tìm kiếm: tiêu đề / mô tả / ảnh chia sẻ / noindex từng trang, mã Google Search Console, xem trước kết quả tìm kiếm; đường dẫn (slug) từng dịch vụ, người, tin.
// Luồng: sửa -> Lưu nháp -> Xem trước (dữ liệu dựng từ nháp đã lưu) -> Xuất bản. Gỡ xuất bản đưa trang về "chưa có trang web".
import { useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { useAction, useApi } from '../lib/hooks.js';
import { date } from '../lib/format.js';
import { Async, Button, Tabs, Tag, confirmBox } from '../ui/index.js';
import { BranchesTab, InfoTab, MediaTab, NewsTab, PeopleTab, PreviewTab, SeoTab, ServicesTab } from './site/parts.jsx';
import './site/editor.css';

export default function SiteEditor() {
  const st = useApi('/api/site/state');
  return <div data-page="site_editor"><Async state={st}>{(r) => <Body r={r} reload={st.reload} />}</Async></div>;
}

function Body({ r, reload }) {
  const [c, setC] = useState(r.content);
  const saved = useRef(JSON.stringify(r.content));
  const [meta, setMeta] = useState({ draft: r.draft, published: r.published });
  const [review, setReview] = useState(r.review);
  const [tab, setTab] = useState('info');
  const [preview, setPreview] = useState(null);
  const dirty = JSON.stringify(c) !== saved.current;
  const set = (patch) => setC((x) => ({ ...x, ...patch }));

  const [save, saving] = useAction(async () => {
    const res = await api('/api/site/draft', 'PUT', { content: c, base_version: meta.draft.version });
    saved.current = JSON.stringify(res.content);
    setC(res.content); setReview(res.review);
    setMeta((m) => ({ ...m, draft: { version: res.version, by: res.by, at: res.at } }));
    setPreview(null);
    return res;
  }, { ok: 'Đã lưu nháp' });

  const [publish, publishing] = useAction(async () => {
    if (dirty) { const s = await save(); if (!s) return undefined; }
    const v = dirty ? undefined : meta.draft.version;
    if (!(await confirmBox('Xuất bản trang web? Mọi người có thể xem trang này trên mạng.', { okText: 'Xuất bản' }))) return undefined;
    const res = await api('/api/site/publish', 'POST', v == null ? {} : { version: v });
    setMeta((m) => ({ ...m, published: { version: res.version, by: res.by, at: res.at, status: 'published' } }));
    if (res.warnings?.length) setReview((x) => ({ ...x, warnings: res.warnings }));
    return res;
  }, { ok: 'Đã xuất bản', after: reload });

  const [unpublish, unpublishing] = useAction(async () => {
    if (!(await confirmBox('Gỡ trang web? Người truy cập sẽ thấy “chưa có trang web”.', { danger: true, okText: 'Gỡ xuất bản' }))) return undefined;
    await api('/api/site/unpublish', 'POST', {});
    setMeta((m) => ({ ...m, published: { ...m.published, status: 'unpublished' } }));
    return true;
  }, { ok: 'Đã gỡ xuất bản', after: reload });

  const [loadPv, loadingPv] = useAction(async () => setPreview(await api('/api/site/preview')));
  const openTab = (k) => { setTab(k); if (k === 'preview' && !dirty) loadPv(); };
  // Xóa ảnh: máy chủ tự gỡ ảnh khỏi bản nháp đã lưu (và tăng số bản nháp). Làm giống vậy ở bản đang soạn và bản đã lưu để không báo "chưa lưu" oan.
  const strip = (x, id) => ({ ...x, logo: x.logo === id ? null : x.logo, cover: x.cover === id ? null : x.cover,
    gallery: x.gallery.filter((g) => g !== id), people: x.people.map((p) => (p.photo === id ? { ...p, photo: null } : p)),
    seo: Object.fromEntries(Object.entries(x.seo).map(([k, s]) => [k, s.image === id ? { ...s, image: null } : s])),
    news: { ...x.news, items: x.news.items.map((it) => (it.image === id ? { ...it, image: null } : it)) } });
  const onDeleted = (id, res) => {
    setC((x) => strip(x, id));
    saved.current = JSON.stringify(strip(JSON.parse(saved.current), id));
    if (res?.draft_changed) setMeta((m) => ({ ...m, draft: { ...m.draft, version: res.version } }));
  };
  const pub = meta.published;
  const live = pub.status === 'published';
  const statusTag = live ? <Tag tone="ok">Đã xuất bản (bản {pub.version})</Tag> : pub.status === 'unpublished' ? <Tag tone="warn">Đã gỡ</Tag> : <Tag>Chưa xuất bản</Tag>;
  return (
    <>
      <div className="se-bar">
        <div className="grow">
          {statusTag} {dirty ? <Tag tone="warn">Có thay đổi chưa lưu</Tag> : <Tag tone="ok">Nháp đã lưu</Tag>}
          <div className="muted">
            Nháp bản {meta.draft.version}{meta.draft.at ? `, sửa ${date(meta.draft.at)} bởi ${meta.draft.by}` : ''}.
            {pub.at ? ` Xuất bản ${date(pub.at)} bởi ${pub.by}.` : ''}
            {live && r.public_path ? <> Địa chỉ: <a href={r.public_path} target="_blank" rel="noopener noreferrer">{r.public_path}</a> (mở trang mới)</> : ''}
          </div>
        </div>
        <Button icon="save" onClick={() => save()} busy={saving} disabled={!dirty} data-act="save">Lưu nháp</Button>
        <Button variant="pri" icon="globe" onClick={() => publish()} busy={publishing} data-act="publish">Xuất bản</Button>
        {live && <Button variant="danger" onClick={() => unpublish()} busy={unpublishing} data-act="unpublish">Gỡ xuất bản</Button>}
      </div>
      {(review.errors.length > 0 || review.warnings.length > 0) && (
        <ul className="se-review card warn" data-review>
          {review.errors.map((e) => <li key={e} className="bad">{e}</li>)}
          {review.warnings.map((w) => <li key={w}>{w}</li>)}
        </ul>
      )}
      <Tabs value={tab} onChange={openTab} tabs={[
        { key: 'info', label: 'Thông tin', icon: 'edit' }, { key: 'branches', label: 'Chi nhánh và giờ', icon: 'map-pin' },
        { key: 'services', label: 'Dịch vụ và giá', icon: 'clipboard-list' }, { key: 'people', label: 'Người hành nghề', icon: 'users' },
        { key: 'media', label: 'Ảnh', icon: 'camera', badge: r.media.length }, { key: 'news', label: 'Tin và ưu đãi', icon: 'megaphone' },
        { key: 'seo', label: 'SEO và tìm kiếm', icon: 'search' }, { key: 'preview', label: 'Xem trước', icon: 'eye' }]} />
      {tab === 'info' && <InfoTab c={c} set={set} r={r} />}
      {tab === 'branches' && <BranchesTab c={c} set={set} r={r} />}
      {tab === 'services' && <ServicesTab c={c} set={set} r={r} />}
      {tab === 'people' && <PeopleTab c={c} set={set} r={r} />}
      {tab === 'media' && <MediaTab r={r} reload={reload} onDeleted={onDeleted} />}
      {tab === 'news' && <NewsTab c={c} set={set} r={r} />}
      {tab === 'seo' && <SeoTab c={c} set={set} r={r} />}
      {tab === 'preview' && (loadingPv && !preview ? <p className="muted">Đang tải…</p> : <PreviewTab data={preview} dirty={dirty} onSave={async () => { if (await save()) loadPv(); }} />)}
      {tab === 'preview' && !preview && !loadingPv && dirty && <p className="muted">Lưu nháp để xem trước.<Button onClick={async () => { if (await save()) loadPv(); }}>Lưu và xem trước</Button></p>}
    </>
  );
}
