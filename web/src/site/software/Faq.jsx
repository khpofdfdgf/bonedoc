// Hỏi đáp: /phan-mem/hoi-dap (Đợt 9, nhóm PM). Câu trả lời là chữ thuần (React tự thoát).
import { ErrorBox, PageLoading } from '../common/Layout.jsx';
import { useJSON } from '../common/api.js';
import { softwarePath, guidePath } from '../common/route.js';
import { Frame } from './frame.jsx';
import { H1Section as Section } from './content.jsx';

export default function Faq() {
  const { data, error, loading, reload } = useJSON('/api/platform/public/software/faq');
  if (loading && !data) return <PageLoading />;
  return (
    <Frame current="" title="Hỏi đáp về phần mềm quản lý phòng khám - Bonedoc">
      <Section id="hoi-dap" title="Hỏi đáp về Bonedoc" lead="Câu trả lời theo đúng những gì phần mềm đang làm được. Phần cần đăng ký với nhà cung cấp được ghi rõ.">
        {error && <ErrorBox error={error} onRetry={reload} />}
        {data && (
          <div className="sw-doc">
            {data.items.map((f) => (
              <div key={f.q} className="sw-qa">
                <h2>{f.q}</h2>
                <p>{f.a}</p>
              </div>
            ))}
          </div>
        )}
        <p className="sx-row" style={{ marginTop: 20 }}>
          <a className="sx-btn sx-btn-pri" href={softwarePath('dung-thu')}>Để lại thông tin</a>
          <a className="sx-btn" href={softwarePath('tinh-nang')}>Tính năng</a>
          <a className="sx-btn" href={guidePath()}>Hướng dẫn sử dụng</a>
        </p>
      </Section>
    </Frame>
  );
}
