// Nhân viên: chỉ xem phiếu lương của mình (đã chốt), in, tải bản mã hóa, khiếu nại.
import { api } from '../../lib/api.js';
import { useApi } from '../../lib/hooks.js';
import { money } from '../../lib/format.js';
import { Async, Button, Card, Muted, Table, promptBox } from '../../ui/index.js';
import { LEGAL, Unlinked, WhenReady, useDo, useLinked } from './common.jsx';

export default function MyPayslips() {
  const link = useLinked();
  const mine = useApi(link.linked ? '/api/hr/payslips/mine' : null);
  const [run] = useDo();
  const complain = async (s) => {
    const content = await promptBox('Nội dung khiếu nại (tối thiểu 10 ký tự):', { required: true, multiline: true });
    if (content) run(() => api(`/api/hr/payslips/${s.id}/complaints`, 'POST', { content }), 'Đã gửi khiếu nại');
  };
  return (
    <WhenReady link={link}>
      {!link.linked ? <Unlinked icon="receipt" /> : (
        <Card title="Phiếu lương của tôi" icon="receipt">
          <Async state={mine}>
            {(rows) => (
              <Table
                rows={rows}
                empty="Chưa có phiếu lương nào được chốt"
                emptyIcon="receipt"
                columns={[
                  { key: 'month', label: 'Tháng' },
                  { key: 'gross', label: 'Tổng thu nhập', num: true, render: (s) => money(s.gross) },
                  { key: 'net', label: 'Thực lĩnh', num: true, render: (s) => money(s.net) },
                  {
                    key: 'act', label: '',
                    render: (s) => (
                      <div className="toolbar">
                        <a className="ghost" href={`/api/hr/payslips/${s.id}/print`} target="_blank" rel="noopener">Xem / In phiếu</a>
                        <a className="ghost" href={`/api/hr/payslips/${s.id}/pdf`} download>Tải PDF</a>
              <a className="ghost" href={`/api/hr/payslips/${s.id}/protected`} download>Tải bản mã hóa</a>
                        <Button variant="ghost" icon="message" onClick={() => complain(s)}>Khiếu nại</Button>
                      </div>
                    ),
                  },
                ]}
              />
            )}
          </Async>
          <Muted>{LEGAL.tax} {LEGAL.insurance}</Muted>
        </Card>
      )}
    </WhenReady>
  );
}
