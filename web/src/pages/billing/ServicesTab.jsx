// fin_services: tab Dịch vụ (danh sách, thêm/sửa, nhập hàng loạt, lịch sử giá) và tab Bảng giá theo đối tượng.
import { useState } from 'react';
import { useAction, useApi, useDebounced } from '../../lib/hooks.js';
import { formData, readAsText } from '../../lib/form.js';
import { money } from '../../lib/format.js';
import { useSession } from '../../lib/session.js';
import { Async, Button, Card, Empty, Field, FormGrid, Icon, Modal, Select, Stat, Stats, Table, Tag, Toolbar, toast } from '../../ui/index.js';
import { fin } from './common.js';

export const CATS = { exam: 'Khám', lab: 'Xét nghiệm', imaging: 'Chẩn đoán hình ảnh', procedure: 'Thủ thuật', package: 'Gói' };
const AUD = { self: 'Tự nguyện', bhyt: 'BHYT', private: 'BH tư nhân', foreign: 'Người nước ngoài', vip: 'VIP' };

export function ServicesTab({ isBook }) {
  const [draft, setDraft] = useState('');
  const q = useDebounced(draft.trim(), 300);
  const [inactive, setInactive] = useState(false);
  const st = useApi('/api/finance/services?q=' + encodeURIComponent(q));
  const [edit, setEdit] = useState(null);         // null | {} (thêm) | dịch vụ (sửa)
  const [importing, setImporting] = useState(false);
  const [history, setHistory] = useState(null);
  const [toggle] = useAction(async (s) => { await fin('/services/' + s.id, 'PUT', { active: !s.active }); }, { after: st.reload });
  const [showHistory] = useAction(async (s) => setHistory({ s, rows: await fin(`/services/${s.id}/history`) }));

  return (
    <>
      <Toolbar>
        <input className="grow" type="search" placeholder="Tìm mã/tên dịch vụ" aria-label="Tìm dịch vụ" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <label><input type="checkbox" checked={inactive} onChange={(e) => setInactive(e.target.checked)} /> Hiện dịch vụ ngưng áp dụng</label>
        {isBook && <Button variant="pri" icon="plus" onClick={() => setEdit({})}>Thêm dịch vụ</Button>}
        {isBook && <Button icon="upload" onClick={() => setImporting(true)}>Nhập hàng loạt</Button>}
      </Toolbar>
      <Card>
        <Async state={st}>{({ services }) => (
          <Table rows={services.filter((s) => inactive || s.active)} empty="Không có dịch vụ phù hợp" emptyIcon="list-ordered" rowClass={(s) => (s.active ? '' : 'muted')} columns={[
            { key: 'code', label: 'Mã' },
            { key: 'name', label: 'Tên', render: (s) => <>{s.name}{!s.active && <> <Tag tone="bad">Ngưng áp dụng</Tag></>}</> },
            { key: 'category', label: 'Nhóm', render: (s) => CATS[s.category] || s.category },
            { key: 'price', label: 'Giá', num: true, render: (s) => money(s.price) },
            { key: 'bhyt_price', label: 'Giá BHYT', num: true, render: (s) => (s.bhyt_price == null ? '' : money(s.bhyt_price)) },
            { key: 'bhyt_code', label: 'Mã BHYT' },
            { key: 'vat_rate', label: 'VAT', num: true, render: (s) => (s.vat_rate ? Math.round(s.vat_rate * 100) + '%' : 'KCT') },
            { key: 'act', label: '', render: (s) => (
              <>
                <Button variant="ghost" iconOnly icon="clock" title="Lịch sử giá" onClick={() => showHistory(s)} />
                {isBook && <Button variant="ghost" iconOnly icon="edit" title="Sửa" onClick={() => setEdit(s)} />}
                {isBook && <Button variant="ghost" onClick={() => toggle(s)}>{s.active ? 'Ngưng' : 'Áp dụng lại'}</Button>}
              </>
            ) },
          ]} />
        )}</Async>
      </Card>
      {history && (
        <Card title={`Lịch sử giá: ${history.s.code}`} icon="clock" actions={<Button variant="ghost" iconOnly icon="x" title="Đóng" onClick={() => setHistory(null)} />}>
          <Table rows={history.rows} empty={<Empty text="Chưa có thay đổi giá" icon="clock" />} rowKey={(x, i) => i} columns={[
            { key: 'changed_at', label: 'Lúc' },
            { key: 'old_price', label: 'Giá cũ', num: true, render: (x) => (x.old_price == null ? '' : money(x.old_price)) },
            { key: 'new_price', label: 'Giá mới', num: true, render: (x) => money(x.new_price) },
            { key: 'changed_by_name', label: 'Người sửa' },
          ]} />
        </Card>
      )}
      <ServiceForm s={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); st.reload(); }} />
      <ImportForm open={importing} onClose={() => setImporting(false)} onDone={st.reload} />
    </>
  );
}

function ServiceForm({ s, onClose, onSaved }) {
  const [save, saving] = useAction(async (e) => {
    const b = formData(e.currentTarget);
    b.vat_rate = b.vat_rate || 0;
    await fin(s.id ? '/services/' + s.id : '/services', s.id ? 'PUT' : 'POST', b);
  }, { ok: 'Đã lưu', after: onSaved });
  return (
    <Modal open={!!s} title={`${s?.id ? 'Sửa' : 'Thêm'} dịch vụ`} icon="list-ordered" onClose={onClose}
      footer={<><Button onClick={onClose} icon="x">Hủy</Button><Button variant="pri" type="submit" form="svc-form" icon="save" busy={saving}>Lưu</Button></>}>
      {s && (
        <form id="svc-form" onSubmit={(e) => { e.preventDefault(); save(e); }}>
          <FormGrid>
            <Field label="Mã"><input name="code" defaultValue={s.code || ''} required /></Field>
            <Field label="Tên"><input name="name" defaultValue={s.name || ''} required /></Field>
            <Field label="Nhóm"><Select name="category" options={CATS} defaultValue={s.category || 'exam'} /></Field>
            <Field label="Giá (₫)"><input type="number" name="price" min="0" defaultValue={s.price ?? 0} required /></Field>
            <Field label="Giá BHYT (₫)"><input type="number" name="bhyt_price" min="0" defaultValue={s.bhyt_price ?? ''} /></Field>
            <Field label="Mã BHYT"><input name="bhyt_code" defaultValue={s.bhyt_code || ''} /></Field>
            <Field label="VAT (0..1, trống = không chịu thuế)"><input type="number" step="0.01" name="vat_rate" min="0" max="1" defaultValue={s.vat_rate || ''} /></Field>
          </FormGrid>
        </form>
      )}
    </Modal>
  );
}

function ImportForm({ open, onClose, onDone }) {
  const [text, setText] = useState('');
  const [res, setRes] = useState(null);
  const [run, busy] = useAction(async () => {
    const rows = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
      const [code, name, category, price, bhyt_price, bhyt_code] = l.split(/[;\t,]/).map((x) => x.trim());
      return { code, name, category: category || undefined, price: Number(price), bhyt_price: bhyt_price ? Number(bhyt_price) : null, bhyt_code };
    });
    const r = await fin('/services/import', 'POST', { rows });
    setRes(r);
    if (r.created || r.updated) { toast('Đã nhập'); onDone(); }
  });
  return (
    <Modal open={open} size="wide" title="Nhập hàng loạt" icon="upload" onClose={onClose}
      footer={<><Button onClick={onClose} icon="x">Đóng</Button><Button variant="pri" icon="upload" busy={busy} onClick={run}>Nhập</Button></>}>
      <p className="muted">Mỗi dòng: mã; tên; nhóm; giá; giá BHYT; mã BHYT. Dán từ Excel (tab) hoặc chọn tệp CSV/TSV (xuất từ Excel: Lưu thành CSV). Tối đa 2000 dòng; dòng lỗi được báo riêng, dòng đúng vẫn được nhập.</p>
      <div className="toolbar"><input type="file" accept=".csv,.tsv,.txt" onChange={async (e) => { const f = e.target.files[0]; if (f) setText(await readAsText(f)); }} /></div>
      <textarea rows={8} aria-label="Dữ liệu nhập" value={text} onChange={(e) => setText(e.target.value)} />
      {res && (
        <>
          <Stats><Stat label="Thêm mới" value={res.created} /><Stat label="Cập nhật" value={res.updated} /><Stat label="Lỗi" value={res.errors.length} /></Stats>
          {res.errors.map((x, i) => <div key={i} className="tag bad">Dòng {x.row} ({x.code ?? ''}): {x.error}</div>)}
        </>
      )}
    </Modal>
  );
}

export function PriceListsTab({ isBook }) {
  const st = useApi('/api/finance/price-lists');
  const [formKey, setFormKey] = useState(0);
  const [add, adding] = useAction(async (e) => {
    const b = formData(e.currentTarget);
    for (const k in b) if (b[k] === '' || b[k] == null) delete b[k];
    await fin('/price-lists', 'POST', b);
    setFormKey((n) => n + 1);
  }, { ok: 'Đã thêm bảng giá', after: st.reload });
  return (
    <>
      {isBook && (
        <form key={formKey} className="card" onSubmit={(e) => { e.preventDefault(); add(e); }}>
          <h3>Thêm bảng giá</h3>
          <FormGrid>
            <Field label="Mã"><input name="code" required /></Field>
            <Field label="Tên"><input name="name" required /></Field>
            <Field label="Đối tượng"><Select name="audience" options={AUD} /></Field>
            <Field label="Hiệu lực từ"><input type="date" name="valid_from" /></Field>
            <Field label="Đến"><input type="date" name="valid_to" /></Field>
          </FormGrid>
          <div className="toolbar"><Button variant="pri" type="submit" icon="plus" busy={adding}>Thêm</Button></div>
        </form>
      )}
      <Card title="Bảng giá hiện có">
        <Async state={st}>{(lists) => (
          <Table rows={lists} empty={<Empty text="Chưa có bảng giá theo đối tượng: dùng giá chung của dịch vụ" icon="banknote" />} columns={[
            { key: 'code', label: 'Mã' },
            { key: 'name', label: 'Tên' },
            { key: 'audience', label: 'Đối tượng', render: (l) => AUD[l.audience] || l.audience },
            { key: 'valid', label: 'Hiệu lực', render: (l) => `${l.valid_from || '...'} → ${l.valid_to || '...'}` },
          ]} />
        )}</Async>
      </Card>
    </>
  );
}
