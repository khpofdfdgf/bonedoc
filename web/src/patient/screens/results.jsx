// Danh sách kết quả xét nghiệm / chẩn đoán hình ảnh đã hiện (mọi phòng khám đã liên kết).
import { useState } from 'react';
import { usePapi, qs } from '../lib.js';
import { Badge, Chips, Empty, Item, Load, Screen, Section } from '../ui.jsx';
import { ErrorsNote, FINE, KIND_ICON, NoProfile, dateOf } from '../hs/parts.jsx';

export const tab = 'records';

const FILTERS = [{ value: '', label: 'Tất cả' }, { value: 'lab', label: 'Xét nghiệm' }, { value: 'imaging', label: 'Hình ảnh' }];

export default function Results({ profile }) {
  const st = usePapi(profile ? '/results' + qs({ profile_id: profile.id }) : null);
  const [cat, setCat] = useState('');
  if (!profile) return <Screen title="Kết quả" back="records"><NoProfile /></Screen>;
  return (
    <Screen title="Kết quả" back="records">
      <Load s={st}>
        {({ items, errors }) => {
          const shown = items.filter((r) => !cat || r.category === cat);
          return (
            <>
              <ErrorsNote errors={errors} />
              <Chips options={FILTERS} value={cat} onChange={setCat} label="Loại kết quả" />
              {!shown.length ? (
                <Empty icon="flask" title="Chưa có kết quả" text="Khi phòng khám trả kết quả, bạn sẽ thấy ở đây và nhận thông báo." />
              ) : (
                <Section>
                  <div className="pa-list">
                    {shown.map((r) => (
                      <Item key={`${r.tenant_code}:${r.kind}:${r.id}`} icon={KIND_ICON[r.kind]} title={r.title}
                        sub={`${dateOf(r.approved_at)} · ${r.tenant_name || r.tenant_code}`}
                        right={r.abnormal ? <Badge tone="warn">Bất thường</Badge> : null}
                        href={`#result?clinic=${r.tenant_code}&kind=${r.kind}&id=${r.id}`} />
                    ))}
                  </div>
                </Section>
              )}
              <p className="hs-fine">{FINE}</p>
            </>
          );
        }}
      </Load>
    </Screen>
  );
}
