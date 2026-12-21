// Thuốc + mã vạch đã gán; gán mã vạch hộp cho thuốc (tìm thuốc theo tên, hoặc mở từ ds_scan với ?code=).
import { useState } from 'react';
import { api, useApi, useAction, useDebounced, go, href, qs, toast, useStaff } from '../lib.js';
import { Screen, Section, Load, Item, Btn, Badge, Empty, Input, Field, ask } from '../ui.js';
import { ScanPad, LotRow, CtrlBadge } from '../ds/parts.jsx';
import { readCode } from '../ds/check.js';

export const roles = ['pharmacist', 'manager'];
export const tab = 'ds_scan';

export default function DsDrug({ params }) {
  return (
    <Screen title={params.id ? 'Thuốc' : 'Gán mã vạch'} back="ds_scan">
      {params.id ? <Detail id={params.id} code={params.code} /> : <Search code={params.code} />}
    </Screen>
  );
}

function CodeBox({ code, setCode }) {
  return (
    <Section title="Mã vạch cần gán">
      {code ? (
        <div className="ds-result warn" data-code>
          <h3>{code}</h3>
          <Btn kind="ghost" onClick={() => setCode('')}>Đổi mã khác</Btn>
        </div>
      ) : <ScanPad onResult={(t) => { const c = readCode(t).code; if (c.length >= 3) setCode(c); else toast('Mã quá ngắn', true); }} label="Quét hoặc gõ mã trên hộp" />}
    </Section>
  );
}

function Search({ code: code0 }) {
  const [code, setCode] = useState(code0 || '');
  const [k, setK] = useState('');
  const key = useDebounced(k.trim(), 300);
  const st = useApi(key.length >= 2 ? '/api/ph/drugs' + qs({ search: key, active: 1 }) : null);
  const list = (st.data || []).slice(0, 30);
  return (
    <>
      <CodeBox code={code} setCode={setCode} />
      <Section title="Tìm thuốc">
        <Input value={k} onChange={(e) => setK(e.target.value)} placeholder="Tên thuốc, hoạt chất, mã thuốc" aria-label="Tìm thuốc" autoComplete="off" />
        {key.length < 2 ? <p className="pa-muted">Gõ ít nhất 2 ký tự.</p>
          : st.loading && !st.data ? <p className="pa-muted">Đang tìm...</p>
            : list.length ? (
              <div className="pa-list">
                {list.map((d) => (
                  <Item key={d.id} icon="pill" title={d.name} sub={[d.strength, d.dosage_form, d.active_ingredient].filter(Boolean).join(' · ')}
                    href={href('ds_drug', { id: d.id, code })} right={<CtrlBadge c={d.control_class} />} />
                ))}
              </div>
            ) : <Empty icon="search" title="Không thấy thuốc" text="Thử từ khóa khác." />}
      </Section>
    </>
  );
}

function Detail({ id, code: code0 }) {
  const st = useApi(`/api/m/ds/drugs/${encodeURIComponent(id)}`);
  const { me } = useStaff();
  const [code, setCode] = useState(code0 || '');
  const isManager = (me.user.roles || []).includes('manager');
  const [assign, busy] = useAction(async (d) => {
    if (!(await ask(`Gán mã ${code} cho thuốc ${d.name} ${d.strength || ''}? Từ nay quét mã này sẽ ra thuốc này.`, { title: 'Gán mã vạch', ok: 'Gán mã' }))) return undefined;
    return api('/api/m/ds/barcodes', 'POST', { code, drug_id: d.id });
  }, { after: (r) => { if (r) { toast('Đã gán mã vạch'); setCode(''); st.reload(); } } });
  const [del, deleting] = useAction(async (b) => {
    if (!(await ask(`Xóa mã ${b.code} khỏi thuốc này?`, { title: 'Xóa mã vạch', ok: 'Xóa', danger: true }))) return undefined;
    return api(`/api/m/ds/barcodes/${b.id}/delete`, 'POST', {});
  }, { after: (r) => { if (r) { toast('Đã xóa mã'); st.reload(); } } });
  return (
    <Load s={st}>
      {({ drug: d, batches, in_stock, barcodes, catalog_barcodes }) => (
        <>
          <div className="ds-ident" data-drug>
            <div className="ds-name">{d.name}</div>
            <div className="ds-sub">{[d.strength, d.dosage_form].filter(Boolean).join(' · ')}</div>
            <div className="ds-meta">{d.active_ingredient} · đơn vị {d.unit}{d.code ? ` · mã ${d.code}` : ''}</div>
            <div className="ds-flags"><CtrlBadge c={d.control_class} /><Badge tone={in_stock > 0 ? 'ok' : 'bad'}>Tồn bán được: {in_stock} {d.unit}</Badge>{!d.active ? <Badge tone="bad">Đã ngừng dùng</Badge> : null}</div>
          </div>
          {d.active ? (
            <>
              <CodeBox code={code} setCode={setCode} />
              {code ? <Btn block icon="link" busy={busy} onClick={() => assign(d)}>Gán mã này cho thuốc</Btn> : null}
            </>
          ) : null}
          <Section title={`Mã vạch đã gán (${barcodes.length})`}>
            {barcodes.length ? (
              <div className="pa-list">
                {barcodes.map((b) => (
                  <Item key={b.id} icon="scan" title={b.code} sub={`${b.by_name || ''} · ${String(b.created_at || '').slice(0, 10)}`}
                    right={isManager ? <Btn kind="ghost" busy={deleting} onClick={() => del(b)}>Xóa</Btn> : null} />
                ))}
              </div>
            ) : <p className="pa-muted">Chưa có mã nào gán cho thuốc này.</p>}
            {catalog_barcodes.length ? <p className="pa-muted">Mã trong danh mục thuốc (bản máy tính): {catalog_barcodes.join(', ')}</p> : null}
          </Section>
          <Section title="Tồn theo lô (chi nhánh của bạn)">
            <div className="ds-lots">
              {batches.length ? batches.map((b, k) => <LotRow key={b.id} b={b} first={k === batches.findIndex((x) => x.state === 'ok')} />) : <p className="pa-muted">Không có tồn.</p>}
            </div>
          </Section>
          <Btn kind="secondary" block onClick={() => go('ds_scan')}>Về kiểm thuốc</Btn>
        </>
      )}
    </Load>
  );
}
