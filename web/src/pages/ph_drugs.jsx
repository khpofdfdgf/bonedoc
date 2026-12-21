// Danh mục thuốc và vật tư. Dược sĩ + quản lý: thêm, sửa giá/đơn vị/mức tồn, ngừng dùng, nhập CSV. Bác sĩ: chỉ tra cứu.
import { useState } from 'react';
import { api } from '../lib/api.js';
import { useAction } from '../lib/hooks.js';
import { money, qs } from '../lib/format.js';
import { useSession } from '../lib/session.js';
import { Async, Button, Card, Select, Table, Tag, Toolbar } from '../ui/index.js';
import { useMulti } from './pharmacy-stock/common.jsx';
import { CC, DrugDetail, ImportCard, NewDrugForm } from './pharmacy-stock/drugs-parts.jsx';

const KIND = (d) => (d.kind === 'supply' ? (d.supply_scope === 'internal' ? 'Vật tư nội bộ' : 'Vật tư bán') : 'Thuốc');

export default function PhDrugs() {
  const { hasRole } = useSession();
  const canEdit = hasRole('pharmacist') || hasRole('manager');
  const [draft, setDraft] = useState({ search: '', cls: '', kind: '' });
  const [f, setF] = useState(draft);
  const [sel, setSel] = useState(null);
  const [panel, setPanel] = useState(null); // 'new' | 'import' | null
  const st = useMulti([
    '/api/ph/drugs' + qs({ search: f.search, control_class: f.cls, kind: f.kind }),
    '/api/ph/availability',
    canEdit ? '/api/ph/levels' : null,
    canEdit ? '/api/ph/alerts' : null,
    canEdit ? '/api/ph/suppliers' : null,
  ]);
  const [toggle] = useAction(async (d) => api('/api/ph/drugs/' + d.id, 'PUT', { active: d.active ? 0 : 1 }), { after: st.reload });
  const search = () => setF({ ...draft, search: draft.search.trim() });

  return (
    <div data-page="ph_drugs">
      <Toolbar>
        <input className="grow" aria-label="Tìm thuốc" placeholder="Tìm theo tên, hoạt chất, mã hoặc mã vạch" value={draft.search}
          onChange={(e) => setDraft({ ...draft, search: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') search(); }} />
        <Select aria-label="Loại" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value })} options={{ '': 'Thuốc và vật tư', drug: 'Chỉ thuốc', supply: 'Chỉ vật tư' }} />
        <Select aria-label="Nhóm kiểm soát" value={draft.cls} onChange={(e) => setDraft({ ...draft, cls: e.target.value })} options={{ '': 'Mọi nhóm kiểm soát', ...CC }} />
        <Button icon="search" onClick={search}>Tìm</Button>
        {canEdit && <Button variant="pri" icon="plus" onClick={() => setPanel(panel === 'new' ? null : 'new')}>Thêm thuốc / vật tư</Button>}
        {canEdit && <Button icon="upload" onClick={() => setPanel(panel === 'import' ? null : 'import')}>Nhập từ CSV</Button>}
      </Toolbar>
      <Async state={st}>
        {([rows, availList, levelList, alerts, suppliers]) => {
          const avail = new Map(availList.map((a) => [a.drug_id, a.available]));
          const levels = new Map((levelList || []).map((l) => [l.drug_id, l]));
          const near = new Set((alerts ? alerts.near_expiry : []).map((x) => x.drug_id));
          const sups = suppliers || [];
          const cur = sel && rows.find((r) => r.id === sel);
          return (
            <>
              {panel === 'new' && canEdit && <NewDrugForm suppliers={sups} onDone={() => { setPanel(null); st.reload(); }} />}
              {panel === 'import' && canEdit && <ImportCard onDone={st.reload} />}
              <Card>
                <Table rows={rows} empty="Không có thuốc/vật tư phù hợp" emptyIcon="pill" rowClass={(d) => (d.id === sel ? 'sel' : '')} columns={[
                  { key: 'code', label: 'Mã' },
                  { key: 'name', label: 'Tên', render: (d) => <>{d.name} {near.has(d.id) ? <Tag tone="warn">Cận date</Tag> : null}</> },
                  { key: 'active_ingredient', label: 'Hoạt chất' },
                  { key: 'strength', label: 'Hàm lượng' },
                  { key: 'dosage_form', label: 'Dạng' },
                  { key: 'unit', label: 'ĐV' },
                  { key: 'kind', label: 'Loại', render: (d) => KIND(d) },
                  { key: 'cc', label: 'Nhóm', render: (d) => <Tag tone={d.control_class === 'normal' ? undefined : 'warn'}>{CC[d.control_class] || d.control_class}</Tag> },
                  { key: 'sale_price', label: 'Giá bán', num: true, className: 'nowrap', render: (d) => money(d.sale_price) },
                  { key: 'avail', label: 'Tồn khả dụng', num: true, render: (d) => {
                    const a = avail.get(d.id) ?? 0, lv = levels.get(d.id);
                    return <>{a} {lv && lv.min_qty > 0 && a < lv.min_qty ? <Tag tone="bad">Sắp hết</Tag> : null}</>;
                  } },
                  { key: 'active', label: 'Trạng thái', render: (d) => (d.active ? <Tag tone="ok">Đang dùng</Tag> : <Tag tone="bad">Ngừng</Tag>) },
                  { key: 'act', label: '', render: (d) => canEdit && (
                    <>
                      <Button variant="ghost" iconOnly icon="edit" title="Giá, đơn vị, thông tin" onClick={() => setSel(d.id)} />
                      <Button variant="ghost" iconOnly icon={d.active ? 'x' : 'check'} title={d.active ? 'Ngừng sử dụng' : 'Dùng lại'} onClick={() => toggle(d)} />
                    </>
                  ) },
                ]} />
              </Card>
              {canEdit && cur && <DrugDetail key={cur.id} d={cur} suppliers={sups} level={levels.get(cur.id)} onClose={() => setSel(null)} onChanged={st.reload} />}
            </>
          );
        }}
      </Async>
    </div>
  );
}
