# Ghép các đặc tả JSON thành DOCX và XLSX.
import json, glob, sys, os

# Trường của một đối tượng: danh sách (đợt 1-2) hoặc một chuỗi đã nối sẵn (đợt 3 trở đi)
def fields_of(e):
    f = e.get('fields', '')
    return f if isinstance(f, str) else ', '.join(f)
from docx import Document
from docx.shared import Pt, RGBColor
from docx.enum.table import WD_TABLE_ALIGNMENT
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

SRC = sys.argv[1]
OUT = os.path.dirname(os.path.abspath(__file__))
mods = [json.load(open(f, encoding='utf-8')) for f in sorted(glob.glob(os.path.join(SRC, '*.json')))]

PHASES = {
    1: ('Nền tảng & Tiếp đón', 'Đăng nhập, phân quyền, bệnh nhân, đăng ký khám, lịch hẹn, tái khám'),
    2: ('Khám & Kê đơn', 'Bệnh án điện tử, kê đơn, cách dùng thuốc, cảnh báo'),
    3: ('Kho thuốc', 'Danh mục thuốc, nhập xuất tồn, lô, hạn dùng'),
    4: ('Tài chính', 'Thu phí, hóa đơn điện tử, BHYT, kế toán'),
    5: ('Nhân sự & Lương', 'Hồ sơ, ca, chấm công, tính lương'),
    6: ('CRM & Đối tác & Báo cáo', 'Chăm sóc khách hàng, đối tác, dashboard quản lý'),
    7: ('Mở rộng & Tích hợp', 'Đa chi nhánh, tích hợp ngoài, tối ưu'),
}
ROLES = ['Admin', 'Quản lý', 'Bác sĩ', 'Điều dưỡng', 'Lễ tân', 'Dược sĩ', 'Thu ngân', 'Kế toán', 'Nhân sự', 'Bệnh nhân']

all_feats = [(m['module'], f) for m in mods for f in m['features']]

# ---------------- DOCX ----------------
doc = Document()
st = doc.styles['Normal']; st.font.name = 'Arial'; st.font.size = Pt(10.5)

def table(headers, rows, widths=None):
    t = doc.add_table(rows=1, cols=len(headers)); t.style = 'Light Grid Accent 1'
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, h in enumerate(headers):
        c = t.rows[0].cells[i]; c.text = h; c.paragraphs[0].runs[0].bold = True
    for r in rows:
        cells = t.add_row().cells
        for i, v in enumerate(r): cells[i].text = str(v)
    return t

doc.add_heading('ĐẶC TẢ PHẦN MỀM QUẢN LÝ PHÒNG KHÁM', 0)
doc.add_paragraph('Phiên bản 1.0 — Tài liệu kế hoạch và đặc tả tính năng')

doc.add_heading('1. Tổng quan', 1)
doc.add_paragraph('Hệ thống gồm hai khối dùng chung một cơ sở dữ liệu và một hệ thống đăng nhập: '
                  'Khối Lâm sàng (tiếp đón, lịch hẹn, tái khám, bệnh án, đơn thuốc, kho thuốc) và '
                  'Khối Doanh nghiệp (tài chính, nhân sự, tiền lương, khách hàng, đối tác, quản lý, quản trị).')
table(['Nhóm', 'Số tính năng', 'Mô tả'],
      [(m['module'], len(m['features']), m['summary']) for m in mods] +
      [('TỔNG', len(all_feats), '')])

doc.add_heading('2. Vai trò người dùng', 1)
table(['Vai trò', 'Phạm vi chính'], [
    ('Admin', 'Cấu hình, người dùng, phân quyền, sao lưu'),
    ('Quản lý', 'Xem báo cáo, duyệt, quản lý chi nhánh'),
    ('Bác sĩ', 'Khám, bệnh án, kê đơn, chỉ định, hẹn tái khám'),
    ('Điều dưỡng', 'Đo sinh hiệu, hỗ trợ khám, hàng chờ'),
    ('Lễ tân', 'Hồ sơ bệnh nhân, đăng ký khám, lịch hẹn'),
    ('Dược sĩ', 'Kho thuốc, phát thuốc, nhà cung cấp'),
    ('Thu ngân', 'Thu phí, hóa đơn, chốt ca'),
    ('Kế toán', 'Sổ sách, công nợ, thuế, lương'),
    ('Nhân sự', 'Hồ sơ nhân viên, ca, chấm công'),
    ('Bệnh nhân', 'Đặt lịch online, xem kết quả, đơn thuốc'),
])

doc.add_heading('3. Lộ trình triển khai', 1)
cnt = {p: sum(1 for _, f in all_feats if f.get('phase') == p) for p in PHASES}
table(['Giai đoạn', 'Tên', 'Nội dung', 'Số tính năng'],
      [(p, n, d, cnt[p]) for p, (n, d) in PHASES.items()])

doc.add_heading('4. Đặc tả chi tiết theo nhóm', 1)
for i, m in enumerate(mods, 1):
    doc.add_heading(f'4.{i}. {m["module"]}', 2)
    doc.add_paragraph(m['summary'])
    doc.add_heading('Danh sách tính năng', 3)
    for f in m['features']:
        p = doc.add_paragraph(style='List Bullet')
        r = p.add_run(f'{f["id"]} — {f["name"]}'); r.bold = True
        p.add_run(f'  [Ưu tiên: {f["priority"]} · Giai đoạn {f["phase"]} · {", ".join(f["roles"])}]').font.color.rgb = RGBColor(0x55, 0x55, 0x55)
        doc.add_paragraph(f['description'])
        a = doc.add_paragraph(); a.add_run('Tiêu chí nghiệm thu: ').italic = True; a.add_run(f['acceptance'])
    doc.add_heading('Dữ liệu chính', 3)
    table(['Đối tượng', 'Trường'], [(e['name'], fields_of(e)) for e in m['entities']])
    doc.add_heading('Quy tắc nghiệp vụ', 3)
    for r in m['rules']: doc.add_paragraph(r, style='List Number')

doc.add_heading('5. Yêu cầu bắt buộc', 1)
for s in ['Bảo mật: mã hóa dữ liệu nhạy cảm, ghi nhật ký mọi lần xem bệnh án.',
          'Tuân thủ: hồ sơ bệnh án điện tử, hóa đơn điện tử, BHYT, Nghị định 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân.',
          'Sao lưu hằng ngày, thử khôi phục định kỳ.',
          'Danh mục thuốc, ICD-10 theo chuẩn Bộ Y tế.']:
    doc.add_paragraph(s, style='List Bullet')

doc.add_heading('6. Rủi ro', 1)
table(['Rủi ro', 'Cách giảm'], [
    ('Phạm vi quá lớn', 'Ra bản nhỏ theo từng giai đoạn'),
    ('Lộ dữ liệu bệnh nhân', 'Phân quyền chặt, mã hóa, kiểm tra bảo mật'),
    ('Nhân viên không quen dùng', 'Đào tạo, giao diện đơn giản'),
    ('Sai thuốc, sai liều', 'Cảnh báo tự động, bác sĩ xác nhận'),
    ('Thay đổi quy định', 'Tách cấu hình thuế, BHYT, mẫu biểu'),
])
docx_path = os.path.join(OUT, 'DacTa_PhanMem_PhongKham.docx'); doc.save(docx_path)

# ---------------- XLSX ----------------
wb = Workbook()
HDR = Font(bold=True, color='FFFFFF'); FILL = PatternFill('solid', fgColor='0B6E4F')
thin = Side(style='thin', color='CCCCCC'); BOR = Border(left=thin, right=thin, top=thin, bottom=thin)
PRI = {'Cao': 'F8D7DA', 'Trung bình': 'FFF3CD', 'Thấp': 'D4EDDA'}

def sheet(ws, headers, rows, widths):
    ws.append(headers)
    for c in ws[1]: c.font = HDR; c.fill = FILL; c.alignment = Alignment(vertical='center', wrap_text=True)
    for r in rows: ws.append(list(r))
    for row in ws.iter_rows(min_row=1):
        for c in row:
            c.border = BOR
            if c.row > 1: c.alignment = Alignment(vertical='top', wrap_text=True)
    for i, w in enumerate(widths, 1): ws.column_dimensions[get_column_letter(i)].width = w
    ws.freeze_panes = 'A2'; ws.auto_filter.ref = ws.dimensions

ws = wb.active; ws.title = 'Tổng quan'
sheet(ws, ['Nhóm', 'Số tính năng', 'Cao', 'Trung bình', 'Thấp', 'Mô tả'],
      [(m['module'], len(m['features']),
        *[sum(1 for f in m['features'] if f['priority'] == p) for p in ('Cao', 'Trung bình', 'Thấp')],
        m['summary']) for m in mods], [30, 12, 8, 12, 8, 80])
n = len(mods) + 1
ws.append(['TỔNG', f'=SUM(B2:B{n})', f'=SUM(C2:C{n})', f'=SUM(D2:D{n})', f'=SUM(E2:E{n})', ''])
for c in ws[ws.max_row]: c.font = Font(bold=True)

ws = wb.create_sheet('Tính năng')
sheet(ws, ['Mã', 'Nhóm', 'Tính năng', 'Mô tả', 'Vai trò', 'Ưu tiên', 'Giai đoạn', 'Tiêu chí nghiệm thu', 'Trạng thái', 'Người phụ trách'],
      [(f['id'], mod, f['name'], f['description'], ', '.join(f['roles']), f['priority'], f['phase'], f['acceptance'], {'done': 'Đã làm', 'partial': 'Một phần', 'todo': 'Chưa làm'}.get(f.get('status'), 'Chưa làm'), f.get('status_note', ''))
       for mod, f in all_feats], [9, 22, 30, 60, 22, 11, 9, 50, 12, 16])
for r in range(2, ws.max_row + 1):
    p = ws.cell(r, 6).value
    if p in PRI: ws.cell(r, 6).fill = PatternFill('solid', fgColor=PRI[p])
from openpyxl.worksheet.datavalidation import DataValidation
dv = DataValidation(type='list', formula1='"Chưa làm,Đang làm,Kiểm thử,Xong"', allow_blank=True)
ws.add_data_validation(dv); dv.add(f'I2:I{ws.max_row}')

ws = wb.create_sheet('Lộ trình')
sheet(ws, ['Giai đoạn', 'Tên', 'Nội dung', 'Số tính năng', 'Số tuần (ước)'],
      [(p, nm, d, f"=COUNTIF('Tính năng'!G:G,{p})", w) for (p, (nm, d)), w in zip(PHASES.items(), [6, 6, 4, 5, 4, 5, 4])],
      [10, 28, 60, 14, 14])
ws.append(['TỔNG', '', '', '=SUM(D2:D8)', '=SUM(E2:E8)'])
for c in ws[ws.max_row]: c.font = Font(bold=True)

ws = wb.create_sheet('Phân quyền')
role_rows = []
for mod, f in all_feats:
    role_rows.append([f['id'], f['name']] + ['✔' if any(r.lower() in x.lower() or x.lower() in r.lower() for x in f['roles']) else '' for r in ROLES])
sheet(ws, ['Mã', 'Tính năng'] + ROLES, role_rows, [9, 36] + [11] * len(ROLES))

ws = wb.create_sheet('Dữ liệu')
sheet(ws, ['Nhóm', 'Đối tượng', 'Trường'],
      [(m['module'], e['name'], fields_of(e)) for m in mods for e in m['entities']], [26, 28, 100])

ws = wb.create_sheet('Quy tắc')
sheet(ws, ['Nhóm', 'STT', 'Quy tắc nghiệp vụ'],
      [(m['module'], i, r) for m in mods for i, r in enumerate(m['rules'], 1)], [26, 6, 110])

xlsx_path = os.path.join(OUT, 'DacTa_PhanMem_PhongKham.xlsx'); wb.save(xlsx_path)
print(docx_path); print(xlsx_path); print('features', len(all_feats))
