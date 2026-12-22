// Bài viết trên trang phần mềm (/phan-mem/bai-viet): admin hệ thống soạn Markdown, tải ảnh, đặt địa chỉ (slug), tiêu đề + mô tả SEO,
// xuất bản / gỡ, xem nhật ký. Máy chủ: platform/modules/blog.js. Xem docs/modules/blog.md và docs/guide/quan-tri-he-thong/bai-viet.md.
import { useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { date } from '../../lib/format.js';
import { formData, readAsDataUrl } from '../../lib/form.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { Async, Button, Card, Empty, Field, FormGrid, Muted, Select, Table, Tag, Toolbar, confirmBox, promptBox, toast } from '../../ui/index.js';

const TONE = { draft: 'warn', published: 'ok', unpublished: 'bad' };
const PUBLIC = '/phan-mem/bai-viet/';

export default function Posts() {
  const [editing, setEditing] = useState(null);   // id bài đang soạn
  const [status, setStatus] = useState('');
  const list = useApi('/api/platform/posts' + (status ? `?status=${status}` : ''));

  const [create] = useAction(async () => {
    const title = await promptBox('Tiêu đề bài viết mới (sửa được sau)', { title: 'Bài viết mới', required: true, maxLength: 150, okText: 'Tạo bài nháp' });
    if (title == null) return null;
    const r = await api('/api/platform/posts', 'POST', { title });
    setEditing(r.id);
    return r;
  }, { ok: 'Đã tạo bài nháp', after: () => list.reload() });

  if (editing) return <Editor id={editing} onClose={() => { setEditing(null); list.reload(); }} />;

  const cols = [
    { key: 'title', label: 'Tiêu đề', render: (p) => <b>{p.title}</b> },
    { key: 'slug', label: 'Địa chỉ', render: (p) => (p.url ? <a href={p.url} target="_blank" rel="noreferrer">{p.url}</a> : <span className="muted">{PUBLIC}{p.slug}</span>) },
    { key: 'status', label: 'Trạng thái', render: (p) => <Tag tone={TONE[p.status]}>{p.status_label}</Tag> },
    { key: 'published_at', label: 'Ngày đăng', render: (p) => date(p.published_at) },
    { key: 'updated_at', label: 'Sửa lần cuối', render: (p) => <>{date(p.updated_at)}<br /><span className="muted">{p.updated_by}</span></> },
    { key: 'act', label: '', render: (p) => <Button data-act="edit" data-id={p.id} icon="edit" onClick={() => setEditing(p.id)}>Sửa</Button> },
  ];
  return (
    <>
      <Muted>Bài viết hiện ở /phan-mem/bai-viet khi đã xuất bản. Bài nháp và bài đã gỡ không ai ngoài quản trị xem được, và không vào sitemap.</Muted>
      <Toolbar>
        <label>Trạng thái{' '}
          <Select id="po-status" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="Tất cả" options={[['draft', 'Nháp'], ['published', 'Đã xuất bản'], ['unpublished', 'Đã gỡ']]} />
        </label>
        <span className="grow" />
        <Button variant="pri" icon="plus" id="po-new" onClick={() => create()}>Bài mới</Button>
      </Toolbar>
      <div className="card" id="posts-list">
        <Async state={list}>{(d) => (
          <>
            <Muted>Nháp: {d.counts.draft} · Đã xuất bản: {d.counts.published} · Đã gỡ: {d.counts.unpublished}</Muted>
            <Table rows={d.items} rowKey="id" columns={cols} empty={<Empty text="Chưa có bài viết" icon="edit" />} />
            <p className="muted" id="po-notice">{d.notice}</p>
          </>
        )}</Async>
      </div>
    </>
  );
}

function Editor({ id, onClose }) {
  const post = useApi(`/api/platform/posts/${id}`);
  const [preview, setPreview] = useState(null);
  const bodyRef = useRef(null);
  const reload = () => { setPreview(null); post.reload(); };
  const fields = (f) => {
    const o = formData(f);
    return { title: o.title, slug: o.slug, seo_title: o.seo_title, description: o.description, body: o.body };
  };
  const [save, saving] = useAction((f) => api(`/api/platform/posts/${id}`, 'PUT', fields(f)), { ok: 'Đã lưu bài viết', after: reload });
  const [publish, publishing] = useAction(async (f) => {
    await api(`/api/platform/posts/${id}`, 'PUT', fields(f));
    return api(`/api/platform/posts/${id}/publish`, 'POST');
  }, { ok: 'Đã xuất bản. Bài hiện ở trang công khai.', after: reload });
  const [unpublish, unpublishing] = useAction(() => api(`/api/platform/posts/${id}/unpublish`, 'POST'), { ok: 'Đã gỡ bài. Địa chỉ công khai trả 404.', after: reload });
  const [remove] = useAction(() => api(`/api/platform/posts/${id}`, 'DELETE'), { ok: 'Đã xóa bài viết', after: onClose });
  const [showPreview, previewing] = useAction(async (f) => { const r = await api('/api/platform/posts/preview', 'POST', { body: formData(f).body, post_id: id }); // bài nháp chưa có ảnh công khai: xem ảnh qua API quản trị
    setPreview(r.html.replaceAll('/api/platform/public/posts/media/', `/api/platform/posts/${id}/media/`));
  });
  const [upload, uploading] = useAction(async (input) => {
    const file = input.files?.[0];
    if (!file) return null;
    if (file.size > 1048576) { toast('Ảnh quá lớn (tối đa 1 MB)', true); input.value = ''; return null; }
    const data = await readAsDataUrl(file);
    const r = await api(`/api/platform/posts/${id}/media`, 'POST', { data });
    input.value = '';
    return r;
  }, { ok: 'Đã tải ảnh lên', after: reload });
  const [setCover] = useAction((mid) => api(`/api/platform/posts/${id}`, 'PUT', { cover_media_id: mid }), { ok: 'Đã đặt ảnh bìa', after: reload });
  const [dropMedia] = useAction((mid) => api(`/api/platform/posts/${id}/media/${mid}`, 'DELETE'), { ok: 'Đã xóa ảnh', after: reload });

  // Chèn ảnh vào Markdown tại vị trí con trỏ
  function insert(url) {
    const ta = bodyRef.current;
    if (!ta) return;
    const at = ta.selectionStart ?? ta.value.length, text = `\n\n![Mô tả ảnh](${url})\n\n`;
    ta.value = ta.value.slice(0, at) + text + ta.value.slice(ta.selectionEnd ?? at);
    ta.focus();
  }
  async function del() { if (await confirmBox('Xóa bài viết này cùng các ảnh của bài? Không khôi phục được.', { danger: true, okText: 'Xóa' })) remove(); }
  async function unp() { if (await confirmBox('Gỡ bài khỏi trang công khai? Địa chỉ sẽ trả 404 (có thể xuất bản lại sau).', { okText: 'Gỡ bài' })) unpublish(); }

  return (
    <Async state={post}>{(p) => (
      <form key={p.updated_at + p.media.length} className="card" id="post-editor" data-id={p.id} onSubmit={(e) => { e.preventDefault(); save(e.currentTarget); }}>
        <Toolbar>
          <Button type="button" variant="ghost" icon="arrow-left" id="po-back" onClick={onClose}>Danh sách</Button>
          <Tag tone={TONE[p.status]}>{p.status_label}</Tag>
          {p.url && <a href={p.url} target="_blank" rel="noreferrer">Xem trang công khai</a>}
          <span className="grow" />
        </Toolbar>
        <Muted id="po-ad">Quảng cáo dịch vụ khám bệnh, chữa bệnh có quy định riêng (Luật Khám bệnh, chữa bệnh 15/2023/QH15). Cần xác nhận nội dung với luật sư trước khi đăng. Không đưa thông tin người bệnh vào bài.</Muted>
        <FormGrid>
          <Field label="Tiêu đề (tối đa 150 ký tự)"><input name="title" defaultValue={p.title} maxLength={150} required /></Field>
          <Field label="Địa chỉ (slug)" hint="Chữ thường không dấu, số, gạch nối. Đổi địa chỉ của bài đã xuất bản thì địa chỉ cũ tự chuyển sang địa chỉ mới (301).">
            <input name="slug" defaultValue={p.slug} maxLength={60} pattern="[a-z0-9]+(-[a-z0-9]+)*" />
          </Field>
          <Field label="Tiêu đề SEO (tối đa 70 ký tự, để trống thì dùng tiêu đề + Bonedoc)"><input name="seo_title" defaultValue={p.seo_title} maxLength={70} /></Field>
          <Field label="Mô tả cho máy tìm kiếm (bắt buộc để xuất bản, tối đa 200 ký tự)"><textarea name="description" rows={3} defaultValue={p.description} maxLength={200} /></Field>
        </FormGrid>
        {p.old_slugs.length > 0 && <Muted>Địa chỉ cũ đang chuyển hướng: {p.old_slugs.map((s) => PUBLIC + s).join(', ')}</Muted>}
        <Field label="Nội dung (Markdown: ## tiêu đề, **đậm**, danh sách, bảng, liên kết; không dùng HTML)">
          <textarea name="body" ref={bodyRef} rows={18} defaultValue={p.body} maxLength={100000} style={{ fontFamily: 'monospace', width: '100%' }} />
        </Field>
        <Card title="Ảnh của bài" icon="edit">
          <Muted>PNG, JPEG hoặc WebP, tối đa 1 MB mỗi ảnh, tối đa 20 ảnh. Bài chỉ dùng được ảnh đã tải lên chính bài này. Ảnh bìa dùng cho danh sách và chia sẻ.</Muted>
          <input type="file" id="po-file" accept="image/png,image/jpeg,image/webp" disabled={uploading} onChange={(e) => upload(e.currentTarget)} />
          <div className="chips" id="po-media">
            {p.media.map((m) => (
              <div key={m.id} className="card" data-media={m.id} style={{ display: 'inline-block', margin: 4 }}>
                <img src={`/api/platform/posts/${p.id}/media/${m.id}`} alt="" width="120" height="80" style={{ objectFit: 'cover', display: 'block' }} />
                <Button type="button" variant="ghost" onClick={() => insert(m.url)}>Chèn vào bài</Button>
                {p.cover_media_id === m.id ? <Tag tone="ok">Ảnh bìa</Tag> : <Button type="button" variant="ghost" onClick={() => setCover(m.id)}>Làm ảnh bìa</Button>}
                <Button type="button" variant="ghost" icon="trash" iconOnly title="Xóa ảnh" aria-label="Xóa ảnh" onClick={() => dropMedia(m.id)} />
              </div>
            ))}
          </div>
        </Card>
        <Toolbar>
          <Button variant="pri" type="submit" icon="save" id="po-save" busy={saving}>Lưu</Button>
          <Button type="button" icon="eye" id="po-preview" busy={previewing} onClick={(e) => showPreview(e.currentTarget.form)}>Xem trước</Button>
          {p.status !== 'published' && <Button type="button" variant="pri" icon="globe" id="po-publish" busy={publishing} onClick={(e) => publish(e.currentTarget.form)}>Xuất bản</Button>}
          {p.status === 'published' && <Button type="button" id="po-unpublish" busy={unpublishing} onClick={unp}>Gỡ bài</Button>}
          <span className="grow" />
          {p.status !== 'published' && <Button type="button" variant="ghost" icon="trash" id="po-delete" onClick={del}>Xóa bài</Button>}
        </Toolbar>
        {preview != null && (
          // preview: HTML do máy chủ dựng từ core/md.js (đã thoát hết), không phải chuỗi người dùng nhập thẳng
          <Card title="Xem trước" icon="eye"><div id="po-preview-box" className="md-preview" dangerouslySetInnerHTML={{ __html: preview }} /></Card>
        )}
        <Card title="Nhật ký bài" icon="log">
          {p.log.length === 0 ? <Muted>Chưa có.</Muted> : (
            <ul id="po-log">{p.log.map((l, k) => <li key={k}>{date(l.at)} · {l.admin} · {LOG[l.action] || l.action}</li>)}</ul>
          )}
        </Card>
      </form>
    )}</Async>
  );
}

const LOG = { create: 'tạo bài', update: 'sửa bài', publish: 'xuất bản', unpublish: 'gỡ bài', media_add: 'tải ảnh', media_delete: 'xóa ảnh' };
