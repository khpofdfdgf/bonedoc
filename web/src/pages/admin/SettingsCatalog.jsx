// Hai thẻ của trang Cấu hình: danh mục dùng chung (thêm, nhập/xuất CSV, ngừng dùng) và tham số pháp lý (chỉ đọc).
import { useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { formData, readAsText } from '../../lib/form.js';
import { downloadUrl } from '../../lib/download.js';
import { Async, Button, Card, Empty, Field, FormGrid, Icon, Select, Table, Tag, Toolbar, promptBox, toast } from '../../ui/index.js';

export function CatalogTab({ isAdmin }) {
  const cats = useApi('/api/adm/catalogs');
  const [picked, setPicked] = useState('');
  const [extra, setExtra] = useState('');   // danh mục mới gõ tay (chưa có mục nào)
  return (
    <Async state={cats}>
      {(list) => {
        const name = extra || picked || list[0]?.catalog || '';
        const options = list.map((c) => [c.catalog, `${c.catalog} (${c.active}/${c.items})`]);
        if (extra && !list.some((c) => c.catalog === extra)) options.push([extra, `${extra} (mới)`]);
        return (
          <>
            <Toolbar>
              <Field label="Danh mục">
                <Select value={name} onChange={(e) => { setExtra(''); setPicked(e.target.value); }} options={options} />
              </Field>
              {isAdmin && (
                <Field label="Danh mục mới">
                  <input placeholder="vd. bhxh_dvkt (chữ thường, số, _)" onBlur={(e) => { const v = e.target.value.trim(); if (v) { setExtra(v); e.target.value = ''; } }}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }} />
                </Field>
              )}
            </Toolbar>
            {name ? <Items key={name} name={name} isAdmin={isAdmin} onChanged={cats.reload} /> : (isAdmin ? null : <Empty text="Chưa có danh mục" icon="list-ordered" />)}
          </>
        );
      }}
    </Async>
  );
}

function Items({ name, isAdmin, onChanged }) {
  const st = useApi(`/api/adm/catalogs/${name}/items`);
  const refresh = () => { st.reload(); onChanged(); };
  const [add, adding] = useAction(async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    await api(`/api/adm/catalogs/${name}/items`, 'POST', formData(f));
    toast('Đã thêm');
    f.reset();
    refresh();
  });
  const [run] = useAction(async (fn) => { await fn(); refresh(); });
  const edit = async (i) => {
    const n = await promptBox('Tên mới:', { required: true, value: i.name, title: 'Sửa tên mục' });
    if (!n) return;
    const d = await promptBox('Có hiệu lực từ ngày (YYYY-MM-DD, để trống = hôm nay):', { pattern: '^\\d{4}-\\d{2}-\\d{2}$', patternMessage: 'Nhập ngày dạng YYYY-MM-DD' });
    if (d == null) return;
    run(() => api(`/api/adm/catalogs/${name}/items/${i.id}`, 'PUT', { name: n, effective_from: d || undefined }));
  };
  const off = async (i) => {
    const r = await promptBox('Lý do ngừng dùng:', { required: true, title: 'Ngừng dùng mục' });
    if (r) run(() => api(`/api/adm/catalogs/${name}/items/${i.id}/deactivate`, 'POST', { reason: r }));
  };
  const on = (i) => run(() => api(`/api/adm/catalogs/${name}/items/${i.id}/activate`, 'POST'));
  return (
    <>
      {isAdmin && (
        <Card title="Thêm hoặc nhập danh mục">
          <form onSubmit={add}>
            <FormGrid>
              <Field label="Mã"><input name="code" required /></Field>
              <Field label="Tên"><input name="name" required /></Field>
              <div style={{ alignSelf: 'end' }}><Button variant="pri" type="submit" icon="plus" busy={adding}>Thêm mục</Button></div>
            </FormGrid>
          </form>
          <ImportCsv name={name} onDone={refresh} />
        </Card>
      )}
      <Card title={`Mục danh mục ${name}`} actions={<Button variant="ghost" icon="download" data-a="export" onClick={() => downloadUrl(`/api/adm/catalogs/${name}/export`, name + '.csv')}>Xuất CSV</Button>}>
        <Async state={st}>
          {(items) => (
            <Table rows={items} empty="Danh mục chưa có mục nào" emptyIcon="list-ordered" columns={[
              { key: 'code', label: 'Mã' },
              { key: 'name', label: 'Tên' },
              { key: 'active', label: 'Trạng thái', render: (i) => (i.active ? <Tag tone="ok">Đang dùng</Tag> : <Tag tone="warn" title={i.deactivated_reason}>Ngừng dùng</Tag>) },
              { key: 'act', label: '', render: (i) => {
                if (!isAdmin) return null;
                return i.active ? (
                  <>
                    <Button variant="ghost" icon="edit" onClick={() => edit(i)}>Sửa tên</Button>{' '}
                    <Button variant="ghost" icon="x" onClick={() => off(i)}>Ngừng dùng</Button>
                  </>
                ) : <Button variant="ghost" icon="check" onClick={() => on(i)}>Dùng lại</Button>;
              } },
            ]} />
          )}
        </Async>
        <p className="muted">Không xóa mục danh mục: chỉ ngừng dùng. Đổi tên có ngày hiệu lực; tra cứu theo ngày cũ vẫn ra tên cũ.</p>
      </Card>
    </>
  );
}

function ImportCsv({ name, onDone }) {
  const file = useRef(null);
  const [res, setRes] = useState(null);
  const [go, busy] = useAction(async (dry) => {
    const f = file.current?.files[0];
    if (!f) { toast('Chọn tệp CSV trước', true); return; }
    const r = await api(`/api/adm/catalogs/${name}/import`, 'POST', { csv: await readAsText(f), dry_run: dry });
    setRes({ ...r, dry });
    if (!dry) onDone();
  });
  return (
    <>
      <Field style={{ display: 'block', marginTop: 8 }} label="Nhập từ tệp CSV (cột code,name[,extra,effective_from]; xuất từ Excel dạng CSV UTF-8)">
        <input ref={file} type="file" accept=".csv,text/csv" />
      </Field>
      <Toolbar>
        <Button variant="ghost" icon="eye" onClick={() => go(true)} disabled={busy}>Kiểm tra tệp</Button>
        <Button variant="pri" icon="upload" onClick={() => go(false)} disabled={busy}>Nhập tệp</Button>
      </Toolbar>
      {res && (
        <div data-import-result>
          <p>{res.dry ? 'Kiểm tra' : 'Đã nhập'}: {res.rows} dòng, mới {res.created}, cập nhật {res.updated}, không đổi {res.unchanged}, lỗi {res.errors.length}</p>
          {res.errors.length > 0 && (
            <Table rowKey="line" rows={res.errors} columns={[{ key: 'line', label: 'Dòng', num: true }, { key: 'code', label: 'Mã' }, { key: 'error', label: 'Lỗi' }]} />
          )}
        </div>
      )}
    </>
  );
}

export function LegalTab() {
  const st = useApi('/api/legal');
  return (
    <Async state={st}>
      {(l) => (
        <Card>
          {l.verified === false && <p className="warn"><Icon name="alert-triangle" size={16} /> Chưa được pháp chế/kế toán xác nhận.</p>}
          <p className="muted">Chỉ đọc. Cập nhật tại config/legal-params.json bởi người có thẩm quyền.</p>
          <pre style={{ whiteSpace: 'pre-wrap', overflow: 'auto', maxHeight: 420 }}>{JSON.stringify(l, null, 2)}</pre>
        </Card>
      )}
    </Async>
  );
}
