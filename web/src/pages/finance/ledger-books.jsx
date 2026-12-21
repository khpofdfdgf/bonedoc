// Sổ cái & thuế, các thẻ sổ sách: bút toán (sổ nhật ký chung), sổ cái tài khoản, công nợ chi tiết, bảng cân đối phát sinh, kỳ kế toán.
// Số liệu theo chuẩn mực kế toán Việt Nam (Thông tư 200/2014/TT-BTC): bút toán phải cân Nợ = Có, kỳ đã khóa không mở lại.
import { useState } from 'react';
import { formData } from '../../lib/form.js';
import { date, money, today } from '../../lib/format.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useSession } from '../../lib/session.js';
import { Async, Button, Card, Empty, Field, FormGrid, Icon, Modal, Stat, Stats, Table, Tag, Toolbar, confirmBox, promptBox } from '../../ui/index.js';
import { CsvButton, DlButton, FIN, Note, csvUrl, fin } from './common.jsx';

const KIND = { auto: 'tự động', manual: 'thủ công', reversal: 'đảo' };
const m = (v) => (v ? money(v) : '');

export const AccountList = ({ accounts }) => <datalist id="acc">{accounts.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}</datalist>;

// Mở chứng từ gốc của một bút toán
export function TraceModal({ id, onClose }) {
  const { go } = useSession();
  const st = useApi(id ? `${FIN}/gl/trace/${id}` : null);
  const t = st.data;
  const s = t?.source;
  const d = s?.document;
  return (
    <Modal open={!!id} title={t ? `Chứng từ gốc của ${t.entry.code}` : 'Chứng từ gốc'} icon="search" onClose={onClose} size="wide"
      footer={<>{s?.tab && <Button icon="external" onClick={() => { onClose(); go(s.tab); }}>Mở tab chứng từ</Button>}<Button icon="x" onClick={onClose}>Đóng</Button></>}>
      <Async state={st}>{(x) => (
        <>
          <p>{x.entry.memo} <span className="muted">· {x.entry.entry_date} · {KIND[x.entry.kind]}</span></p>
          {x.reversal_of && <p className="tag warn">Đảo của {x.reversal_of.code}</p>}
          {x.reversed_by && <p className="tag bad">Đã bị đảo bởi {x.reversed_by.code}</p>}
          {d
            ? <div className="table-wrap"><table><tbody>{Object.entries(d).map(([k, v]) => <tr key={k}><th>{k}</th><td>{String(v ?? '')}</td></tr>)}</tbody></table></div>
            : <p className="muted">{x.source.type === 'manual' || !x.source.type ? 'Bút toán thủ công, không có chứng từ gốc ở module khác.' : 'Không còn dữ liệu chứng từ gốc.'}</p>}
          {x.source.attachments?.length > 0 && (
            <p>Đính kèm: {x.source.attachments.map((a, i) => <span key={a.id}>{i > 0 && ', '}<a href={`${FIN}/attachments/${a.id}`} target="_blank" rel="noopener">{a.filename}</a></span>)}</p>
          )}
        </>
      )}</Async>
    </Modal>
  );
}

const TraceBtn = ({ id, onTrace }) => <Button variant="ghost" icon="search" iconSize={14} title="Mở chứng từ gốc" onClick={() => onTrace(id)}>Chứng từ</Button>;

// ---------------- Bút toán
export function Journal({ q, accounts, refresh }) {
  const [jq, setJq] = useState('');
  const [term, setTerm] = useState('');
  const [form, setForm] = useState(false);
  const [tr, setTr] = useState(null);
  const url = `/gl/journal?${q}`;
  const st = useApi(`${FIN}${url}&q=${encodeURIComponent(term)}`);
  const [reverse] = useAction(async (id, reason) => fin(`/gl/journal/${id}/reverse`, 'POST', { reason }), { ok: 'Đã lập bút toán đảo', after: refresh });
  const rev = async (e) => {
    const reason = await promptBox('Lý do đảo bút toán (tối thiểu 5 ký tự):', { required: true, title: 'Lập bút toán đảo' });
    if (reason) reverse(e.id, reason);
  };
  return (
    <>
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setTerm(jq.trim()); }}>
        <input value={jq} onChange={(e) => setJq(e.target.value)} placeholder="Tìm số bút toán, diễn giải, chứng từ" aria-label="Tìm" />
        <Button variant="ghost" type="submit" icon="search">Tìm</Button>
        <Button variant="pri" icon="plus" onClick={() => setForm(true)}>Lập bút toán thủ công</Button>
        <CsvButton url={url} name="nhat-ky-chung.csv" />
      </form>
      {form && <JournalForm accounts={accounts} close={() => setForm(false)} done={() => { setForm(false); refresh(); }} />}
      <Card title="Sổ nhật ký chung">
        <Async state={st}>{(j) => (
          <>
            {j.entries.length ? (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Số</th><th>Ngày</th><th>Diễn giải / tài khoản</th><th className="num">Nợ</th><th className="num">Có</th><th /></tr></thead>
                  <tbody>
                    {j.entries.map((e) => [
                      <tr key={e.id}>
                        <td><b>{e.code}</b></td><td>{e.entry_date}</td>
                        <td><b>{e.memo}</b> <Tag tone={e.kind === 'manual' ? 'warn' : e.kind === 'reversal' ? 'bad' : 'ok'}>{KIND[e.kind]}</Tag></td>
                        <td /><td />
                        <td>
                          <TraceBtn id={e.id} onTrace={setTr} />{' '}
                          {e.kind !== 'reversal' && <Button variant="ghost" icon="repeat" iconSize={14} title="Lập bút toán đảo" onClick={() => rev(e)}>Đảo</Button>}
                        </td>
                      </tr>,
                      ...e.lines.map((l, i) => (
                        <tr key={`${e.id}-${i}`}>
                          <td /><td />
                          <td>&nbsp;&nbsp;{l.account}{l.party_name && <span className="muted"> · {l.party_name}</span>}</td>
                          <td className="num">{m(l.debit)}</td><td className="num">{m(l.credit)}</td><td />
                        </tr>
                      )),
                    ])}
                  </tbody>
                </table>
              </div>
            ) : <Empty text='Chưa có bút toán trong kỳ. Bấm "Ghi sổ tự động" để lên sổ các chứng từ.' icon="log" />}
            <Note>{j.note}</Note>
          </>
        )}</Async>
      </Card>
      <TraceModal id={tr} onClose={() => setTr(null)} />
    </>
  );
}

function JournalForm({ accounts, close, done }) {
  const [rows, setRows] = useState([{}, {}]);
  const set = (i, k, v) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const dr = rows.reduce((a, x) => a + (Number(x.debit) || 0), 0);
  const cr = rows.reduce((a, x) => a + (Number(x.credit) || 0), 0);
  const balanced = dr === cr && dr > 0;
  const [save, saving] = useAction(async (body) => fin('/gl/journal', 'POST', body), { ok: 'Đã ghi bút toán', after: done });
  const submit = (e) => {
    e.preventDefault();
    const b = formData(e.currentTarget);
    const lines = rows.filter((x) => x.account).map((x) => ({ account: x.account.trim(), debit: Number(x.debit) || 0, credit: Number(x.credit) || 0, ...(x.party_name ? { party_name: x.party_name } : {}) }));
    save({ date: b.date, memo: b.memo, lines });
  };
  return (
    <form className="card" onSubmit={submit}>
      <h3>Bút toán thủ công</h3>
      <AccountList accounts={accounts} />
      <FormGrid>
        <Field label="Ngày"><input type="date" name="date" defaultValue={today()} required /></Field>
        <Field label="Diễn giải / lý do"><input name="memo" required minLength={3} /></Field>
      </FormGrid>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Tài khoản</th><th className="num">Nợ</th><th className="num">Có</th><th>Đối tượng</th><th /></tr></thead>
          <tbody>
            {rows.map((x, i) => (
              <tr key={i}>
                <td><input list="acc" value={x.account || ''} onChange={(e) => set(i, 'account', e.target.value)} size={7} aria-label="Tài khoản" /></td>
                <td><input type="number" min="0" value={x.debit || ''} onChange={(e) => set(i, 'debit', e.target.value)} aria-label="Nợ" /></td>
                <td><input type="number" min="0" value={x.credit || ''} onChange={(e) => set(i, 'credit', e.target.value)} aria-label="Có" /></td>
                <td><input value={x.party_name || ''} onChange={(e) => set(i, 'party_name', e.target.value)} aria-label="Đối tượng" /></td>
                <td>{rows.length > 2 && <Button variant="ghost" iconOnly icon="x" iconSize={14} title="Xóa dòng" onClick={() => setRows(rows.filter((_, j) => j !== i))} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Toolbar>
        <Button variant="ghost" icon="plus" onClick={() => setRows([...rows, {}])}>Thêm dòng</Button>
        <Tag tone={balanced ? 'ok' : 'bad'}>Nợ {money(dr)} · Có {money(cr)}{balanced ? ' · cân' : ' · chưa cân'}</Tag>
        <Button variant="pri" type="submit" icon="save" busy={saving}>Ghi sổ</Button>
        <Button variant="ghost" onClick={close}>Hủy</Button>
      </Toolbar>
    </form>
  );
}

// ---------------- Sổ cái tài khoản
export function GeneralLedger({ q, accounts, mem, setMem }) {
  const [acct, setAcct] = useState(mem.glAccount);
  const [tr, setTr] = useState(null);
  const url = `/gl/ledger?account=${encodeURIComponent(mem.glAccount)}&${q}`;
  const st = useApi(FIN + url);
  const go = (e) => { e.preventDefault(); setMem({ ...mem, glAccount: acct.trim() || '111' }); };
  return (
    <>
      <form className="toolbar" onSubmit={go}>
        <Field label="Tài khoản"><input list="acc" value={acct} onChange={(e) => setAcct(e.target.value)} size={8} aria-label="Tài khoản" /></Field>
        <AccountList accounts={accounts} />
        <Button variant="pri" type="submit" icon="search">Xem sổ cái</Button>
        <CsvButton url={url} name={`so-cai-${mem.glAccount}.csv`} />
      </form>
      <Async state={st}>{(l) => (
        <>
          <Stats>
            <Stat label="Tài khoản" value={`${l.account.code} · ${l.account.name}`} />
            <Stat label="Dư đầu kỳ" value={money(l.opening)} />
            <Stat label="Phát sinh Nợ" value={money(l.debit)} />
            <Stat label="Phát sinh Có" value={money(l.credit)} />
            <Stat label="Dư cuối kỳ" value={<b>{money(l.closing)}</b>} />
          </Stats>
          <Card title={`Sổ cái tài khoản ${l.account.code}`}>
            <Table rows={l.rows} rowKey={(_, i) => i} empty="Không có dữ liệu" emptyIcon="database" columns={[
              { key: 'entry_date', label: 'Ngày' }, { key: 'entry_code', label: 'Số BT' }, { key: 'source_code', label: 'Chứng từ gốc' },
              { key: 'memo', label: 'Diễn giải' }, { key: 'party_name', label: 'Đối tượng' },
              { key: 'debit', label: 'Nợ', num: true, render: (x) => m(x.debit) }, { key: 'credit', label: 'Có', num: true, render: (x) => m(x.credit) },
              { key: 'balance', label: 'Số dư', num: true, render: (x) => money(x.balance) },
              { key: 'tr', label: '', render: (x) => <TraceBtn id={x.entry_id} onTrace={setTr} /> },
            ]} />
          </Card>
        </>
      )}</Async>
      <TraceModal id={tr} onClose={() => setTr(null)} />
    </>
  );
}

// ---------------- Công nợ chi tiết
export function SubLedger({ q, accounts, mem, setMem }) {
  const [acct, setAcct] = useState(mem.subAccount);
  const [pq, setPq] = useState('');
  const [term, setTerm] = useState('');
  const [party, setParty] = useState(null);
  const [tr, setTr] = useState(null);
  const base = `account=${encodeURIComponent(mem.subAccount)}&${q}`;
  const url = party ? `/gl/subledger?${base}&party=${encodeURIComponent(party)}` : `/gl/subledger?${base}&q=${encodeURIComponent(term)}`;
  const st = useApi(FIN + url);
  const go = (e) => { e.preventDefault(); setMem({ ...mem, subAccount: acct.trim() || '131' }); setTerm(pq.trim()); setParty(null); };
  return (
    <>
      <form className="toolbar" onSubmit={go}>
        <Field label="Tài khoản"><input list="acc" value={acct} onChange={(e) => setAcct(e.target.value)} size={8} /></Field>
        <AccountList accounts={accounts} />
        <input value={pq} onChange={(e) => setPq(e.target.value)} placeholder="Tìm tên đối tượng" aria-label="Tìm đối tượng" />
        <Button variant="pri" type="submit" icon="search">Xem</Button>
      </form>
      <Async state={st}>{(s) => (party ? (
        <>
          <Toolbar>
            <Button variant="ghost" icon="arrow-left" onClick={() => setParty(null)}>Tất cả đối tượng</Button>
            <CsvButton url={url} name="cong-no-chi-tiet.csv" />
          </Toolbar>
          <Stats>
            <Stat label="Đối tượng" value={s.party.party_name || party} />
            <Stat label="Dư đầu kỳ" value={money(s.opening)} />
            <Stat label="Phát sinh Nợ" value={money(s.debit)} />
            <Stat label="Phát sinh Có" value={money(s.credit)} />
            <Stat label="Dư cuối kỳ" value={<b>{money(s.closing)}</b>} />
          </Stats>
          <Card>
            <Table rows={s.rows} rowKey={(_, i) => i} empty="Không có dữ liệu" emptyIcon="database" columns={[
              { key: 'entry_date', label: 'Ngày' }, { key: 'entry_code', label: 'Số BT' }, { key: 'source_code', label: 'Chứng từ gốc' }, { key: 'memo', label: 'Diễn giải' },
              { key: 'debit', label: 'Nợ', num: true, render: (x) => m(x.debit) }, { key: 'credit', label: 'Có', num: true, render: (x) => m(x.credit) },
              { key: 'balance', label: 'Số dư', num: true, render: (x) => money(x.balance) },
              { key: 'tr', label: '', render: (x) => <TraceBtn id={x.entry_id} onTrace={setTr} /> },
            ]} />
          </Card>
        </>
      ) : (
        <>
          <Stats>
            <Stat label="Số đối tượng" value={s.parties.length} />
            <Stat label="Tổng dư cuối kỳ" value={<b>{money(s.total_closing)}</b>} />
          </Stats>
          <Card title={`Sổ chi tiết công nợ tài khoản ${s.account.code}`}>
            <Table rows={s.parties} rowKey={(p) => `${p.party_type}:${p.party_id}`} empty="Chưa có công nợ trong kỳ" emptyIcon="users" columns={[
              { key: 'party_type', label: 'Loại' }, { key: 'party_name', label: 'Đối tượng' },
              { key: 'opening', label: 'Dư đầu kỳ', num: true, render: (p) => money(p.opening) },
              { key: 'debit', label: 'Phát sinh Nợ', num: true, render: (p) => money(p.debit) },
              { key: 'credit', label: 'Phát sinh Có', num: true, render: (p) => money(p.credit) },
              { key: 'closing', label: 'Dư cuối kỳ', num: true, render: (p) => money(p.closing) },
              { key: 'act', label: '', render: (p) => <Button variant="ghost" icon="eye" iconSize={14} onClick={() => setParty(`${p.party_type}:${p.party_id}`)}>Chi tiết</Button> },
            ]} />
            <Toolbar><CsvButton url={`/gl/subledger?${base}`} name="cong-no-chi-tiet.csv" /></Toolbar>
          </Card>
        </>
      ))}</Async>
      <TraceModal id={tr} onClose={() => setTr(null)} />
    </>
  );
}

// ---------------- Bảng cân đối số phát sinh
const TB_KEYS = ['open_debit', 'open_credit', 'debit', 'credit', 'close_debit', 'close_credit'];
export function Trial({ q }) {
  const url = '/gl/trial?' + q;
  const st = useApi(FIN + url);
  return (
    <Async state={st}>{(t) => (
      <>
        <Stats>
          <Stat label="Cân đối" value={t.balanced ? <Tag tone="ok">Cân</Tag> : <Tag tone="bad">Lệch</Tag>} />
          <Stat label="Tổng phát sinh Nợ" value={money(t.total.debit)} />
          <Stat label="Tổng phát sinh Có" value={money(t.total.credit)} />
        </Stats>
        <Card title="Bảng cân đối số phát sinh">
          <Table rows={t.rows} rowKey="code" empty="Không có dữ liệu" emptyIcon="database" columns={[
            { key: 'code', label: 'Tài khoản' }, { key: 'name', label: 'Tên' },
            ...[['open_debit', 'Đầu kỳ Nợ'], ['open_credit', 'Đầu kỳ Có'], ['debit', 'Phát sinh Nợ'], ['credit', 'Phát sinh Có'], ['close_debit', 'Cuối kỳ Nợ'], ['close_credit', 'Cuối kỳ Có']]
              .map(([key, label]) => ({ key, label, num: true, render: (x) => m(x[key]) })),
          ]} foot={<tr><td /><td><b>Cộng</b></td>{TB_KEYS.map((k) => <td key={k} className="num"><b>{money(t.total[k])}</b></td>)}</tr>} />
          <Toolbar><CsvButton url={url} name="bang-can-doi-phat-sinh.csv" /></Toolbar>
        </Card>
      </>
    )}</Async>
  );
}

// ---------------- Kỳ kế toán
export function Periods({ q, refresh }) {
  const st = useApi(`${FIN}/gl/periods?${q}`);
  const [close] = useAction(async (p) => fin(`/gl/periods/${p}/close`, 'POST', {}), { ok: (_r) => 'Đã khóa kỳ', after: refresh });
  const ask = async (p) => { if (await confirmBox(`Khóa kỳ ${p}? Không thể mở lại.`, { danger: true, okText: 'Khóa kỳ' })) close(p); };
  return (
    <Card title="Kỳ kế toán">
      <Async state={st}>{({ periods }) => (
        <Table rows={periods} rowKey="period" empty="Chưa có kỳ nào" emptyIcon="clock" columns={[
          { key: 'period', label: 'Kỳ' },
          { key: 'status', label: 'Trạng thái', render: (x) => (x.status === 'closed'
            ? <Tag tone="ok"><Icon name="lock" size={12} /> Đã khóa {date(x.closed_at)}</Tag> : <Tag tone="warn">Đang mở</Tag>) },
          { key: 'entries', label: 'Bút toán', num: true },
          { key: 'debit', label: 'Phát sinh Nợ', num: true, render: (x) => money(x.debit) },
          { key: 'credit', label: 'Phát sinh Có', num: true, render: (x) => money(x.credit) },
          { key: 'act', label: '', render: (x) => (x.status === 'open' && x.period <= today().slice(0, 7)
            ? <Button variant="danger" icon="lock" iconSize={14} onClick={() => ask(x.period)}>Khóa kỳ</Button> : null) },
        ]} />
      )}</Async>
      <Note>Khóa kỳ: ghi nốt chứng từ chưa lên sổ, kiểm tra mọi bút toán cân Nợ = Có, rồi không cho ghi thêm vào kỳ. Không mở lại kỳ đã khóa; sai sót ghi bút toán đảo ở kỳ đang mở.</Note>
    </Card>
  );
}

export { DlButton, csvUrl };
