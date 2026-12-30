// Đọc kết quả CĐHA (KB-22): danh sách chỉ định hình ảnh, nhập mô tả/kết luận từ mẫu, duyệt (ký mô phỏng), liên kết PACS, xem ảnh (DICOM/ảnh thường) và vẽ chú thích.
// Trình xem tích hợp chỉ đọc DICOM không nén (little endian, 8/16 bit, đơn sắc); ảnh nén cần mở bằng PACS.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { qs } from '../lib/format.js';
import { formData } from '../lib/form.js';
import { useAction, useApi } from '../lib/hooks.js';
import { Async, Button, Card, Empty, Field, Icon, Stat, Stats, Table, Tag, confirmBox, toast } from '../ui/index.js';
import { A } from './clinical/common.js';
import ImageViewer from './clinical/ImageViewer.jsx';
import ViewerPanel from './imaging/ViewerPanel.jsx';

const ST = { pending: ['warn', 'Chờ đọc'], draft: ['warn', 'Nháp'], approved: ['ok', 'Đã duyệt'] };

const needNet = (what) => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    toast(`Cần có mạng để ${what}`, true);
    return false;
  }
  return true;
};

export default function ClinImaging() {
  const [openId, setOpenId] = useState(null);
  return <div data-page="clin_imaging">{openId ? <Detail id={openId} onBack={() => setOpenId(null)} /> : <List onOpen={setOpenId} />}</div>;
}

function List({ onOpen }) {
  const [f, setF] = useState({ status: '', q: '' });
  const st = useApi(`${A}/imaging/reports${qs(f)}`);
  return (
    <Async state={st}>
      {(rows) => {
        const n = (s) => rows.filter((x) => x.report_status === s).length;
        return (
          <>
            <Stats>
              <Stat label="Chờ đọc" value={n('pending')} />
              <Stat label="Nháp" value={n('draft')} />
              <Stat label="Đã duyệt" value={n('approved')} />
            </Stats>
            <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setF(formData(e.currentTarget)); }}>
              <input name="q" placeholder="Bệnh nhân, mã hoặc dịch vụ" defaultValue={f.q} aria-label="Tìm" />
              <select name="status" defaultValue={f.status} aria-label="Trạng thái">
                <option value="">Tất cả</option>
                {Object.entries(ST).map(([k, v]) => <option key={k} value={k}>{v[1]}</option>)}
              </select>
              <Button variant="pri" type="submit" icon="filter">Lọc</Button>
            </form>
            <Card>
              <Table rows={rows} empty={<Empty text="Không có chỉ định cần đọc" icon="camera" />} columns={[
                { key: 'created_at', label: 'Lúc chỉ định', render: (x) => String(x.created_at).slice(0, 16) },
                { key: 'full_name', label: 'Bệnh nhân', render: (x) => <><b>{x.full_name}</b> <span className="muted">{x.patient_code}</span></> },
                { key: 'service_name', label: 'Dịch vụ' },
                { key: 'accession', label: 'Mã phiếu', render: (x) => x.accession || '' },
                { key: 'studies', label: 'Ảnh' },
                { key: 'report_status', label: 'Trạng thái', render: (x) => <Tag tone={ST[x.report_status][0]}>{ST[x.report_status][1]}</Tag> },
                { key: 'act', label: '', render: (x) => <Button icon="edit" iconSize={14} onClick={() => onOpen(x.id)}>Mở</Button> },
              ]} />
            </Card>
          </>
        );
      }}
    </Async>
  );
}

function Detail({ id, onBack }) {
  const st = useApi(`${A}/imaging/${id}/report`);
  const tpl = useApi(`${A}/imaging/templates`);
  return (
    <Async state={st}>
      {(d) => <DetailBody key={`${d.report_status}:${d.report?.reported_at ?? ''}`} id={id} d={d} templates={tpl.data || []} reload={st.reload} onBack={onBack} />}
    </Async>
  );
}

function DetailBody({ id, d, templates, reload, onBack }) {
  const r = d.report, locked = d.report_status === 'approved';
  const [text, setText] = useState({ description: r?.description || '', conclusion: r?.conclusion || '' });
  const [tplKey, setTplKey] = useState('');
  const [view, setView] = useState(null);
  const [partner, setPartner] = useState(null);
  const body = () => ({ template_key: tplKey || undefined, description: text.description, conclusion: text.conclusion });

  const [saveDraft, saving] = useAction(async () => {
    if (!needNet('lưu nháp CĐHA')) return null;
    const r = await api(`${A}/imaging/${id}/report`, 'POST', body());
    toast('Đã lưu nháp');
    return r;
  }, { after: (r) => { if (r) reload(); } });
  const [approve, approving] = useAction(async () => {
    if (!needNet('duyệt và ký CĐHA')) return null;
    await api(`${A}/imaging/${id}/report`, 'POST', body());
    await api(`${A}/imaging/${id}/approve`, 'POST');
    toast('Đã duyệt và ký');
    return true;
  }, { after: (r) => { if (r) reload(); } });
  const [link, linking] = useAction(async (b) => {
    if (!needNet('liên kết ảnh')) return null;
    const r = await api(`${A}/imaging/${id}/studies`, 'POST', b);
    toast('Đã liên kết');
    return r;
  }, { after: (r) => { if (r) reload(); } });

  const pickTemplate = async (key) => {
    const t = templates.find((x) => x.key === key);
    if (!t) { setTplKey(''); return; }
    if ((text.description.trim() || text.conclusion.trim()) && !(await confirmBox('Thay nội dung đang nhập bằng mẫu?'))) return;
    setTplKey(key);
    setText({ description: t.description, conclusion: t.conclusion });
  };
  const submitLink = (e) => {
    e.preventDefault();
    const b = formData(e.currentTarget);
    link(b.attachment_id ? { kind: 'attachment', attachment_id: Number(b.attachment_id) } : { kind: 'pacs', study_uid: b.study_uid });
  };

  return (
    <>
      <div className="toolbar">
        <Button variant="ghost" icon="arrow-left" onClick={onBack}>Danh sách</Button>
        <Tag tone={ST[d.report_status][0]}>{ST[d.report_status][1]}</Tag>
      </div>
      <Card>
        <h3>{d.order.service_name} - {d.order.full_name} <span className="muted">{d.order.patient_code}</span></h3>
        <p className="muted">
          {d.order.dx_hint ? `Chẩn đoán sơ bộ: ${d.order.dx_hint}. ` : ''}
          {d.order.order_note ? `Ghi chú chỉ định: ${d.order.order_note}` : ''}
        </p>
        <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
          <Field label="Mẫu báo cáo">
            <select value={tplKey} disabled={locked} onChange={(e) => pickTemplate(e.target.value)}>
              <option value="">Chọn mẫu để điền sẵn…</option>
              {templates.map((t) => <option key={t.key} value={t.key}>{t.name} ({t.modality})</option>)}
            </select>
          </Field>
          <Field label="Mô tả hình ảnh"><textarea rows={6} readOnly={locked} value={text.description} onChange={(e) => setText({ ...text, description: e.target.value })} /></Field>
          <Field label="Kết luận"><textarea rows={3} readOnly={locked} value={text.conclusion} onChange={(e) => setText({ ...text, conclusion: e.target.value })} /></Field>
          {locked ? (
            <p className="muted">Duyệt bởi {r.approved_by} lúc {String(r.approved_at).slice(0, 16)}. Chữ ký mô phỏng {r.signature} (chưa có giá trị pháp lý, cần nhà cung cấp chữ ký số).</p>
          ) : (
            <div className="toolbar">
              <Button variant="pri" icon="save" busy={saving} onClick={saveDraft} data-act="save-imaging-draft">Lưu nháp</Button>
              <Button icon="signature" iconSize={14} busy={approving} disabled={!r} onClick={approve} data-act="approve-imaging">Duyệt và ký</Button>
            </div>
          )}
        </div>
      </Card>
      <Card title="Ảnh và PACS" icon="camera">
        {d.studies.length ? (
          <Table rows={d.studies} columns={[
            { key: 'kind', label: 'Loại', render: (s) => (s.kind === 'pacs' ? 'PACS' : s.kind === 'partner' ? `Đối tác: ${s.partner_name || ''}` : 'Tệp đính kèm') },
            { key: 'study_uid', label: 'Mã', render: (s) => (s.kind === 'partner' ? s.accession : s.study_uid || `Tệp #${s.attachment_id}`) },
            { key: 'act', label: '', render: (s) => {
              if (s.kind === 'partner') return s.ext_order_id ? <Button icon="eye" iconSize={14} onClick={() => setPartner(partner === s.ext_order_id ? null : s.ext_order_id)}>Xem ảnh đối tác</Button> : <span className="muted">Không còn dữ liệu</span>;
              if (s.kind !== 'pacs') return <Button icon="eye" iconSize={14} onClick={() => setView(s.attachment_id)}>Xem ảnh</Button>;
              return s.open_url && /^https?:\/\//i.test(s.open_url)
                ? <a href={s.open_url} target="_blank" rel="noopener noreferrer"><Button icon="external" iconSize={14}>Mở trên PACS</Button></a>
                : <span className="muted">Chưa cấu hình URL PACS (quản trị)</span>;
            } },
          ]} />
        ) : <p className="muted">Chưa liên kết ảnh.</p>}
        <form className="toolbar" onSubmit={submitLink}>
          <input name="study_uid" placeholder="Study Instance UID (ví dụ 1.2.840.113619...)" style={{ minWidth: 280 }} aria-label="Study Instance UID" />
          <input name="attachment_id" type="number" min={1} placeholder="hoặc mã tệp đính kèm" style={{ width: 190 }} aria-label="Mã tệp đính kèm" />
          <Button type="submit" icon="link" iconSize={14} busy={linking}>Liên kết ảnh</Button>
        </form>
        {view != null && <ImageViewer attId={view} />}
        {partner != null && <ViewerPanel url={`/api/imaging/orders/${partner}/series`} height={480} />}
      </Card>
    </>
  );
}
