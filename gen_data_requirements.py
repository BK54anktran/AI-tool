import sys
sys.stdout.reconfigure(encoding='utf-8')

from docx import Document
from docx.shared import Pt, RGBColor, Cm, Inches
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement
import datetime

doc = Document()

# ── Styles ──────────────────────────────────────────────────────────────
style = doc.styles['Normal']
style.font.name = 'Arial'
style.font.size = Pt(11)

def heading(text, level=1, color=None):
    p = doc.add_heading(text, level=level)
    if color:
        for run in p.runs:
            run.font.color.rgb = RGBColor(*color)
    return p

def para(text, bold=False, italic=False, size=None):
    p = doc.add_paragraph()
    run = p.add_run(text)
    run.bold = bold
    run.italic = italic
    if size:
        run.font.size = Pt(size)
    return p

def table_with_header(headers, rows, col_widths=None):
    t = doc.add_table(rows=1+len(rows), cols=len(headers))
    t.style = 'Table Grid'
    # Header row
    hrow = t.rows[0]
    for i, h in enumerate(headers):
        cell = hrow.cells[i]
        cell.text = h
        for run in cell.paragraphs[0].runs:
            run.bold = True
            run.font.color.rgb = RGBColor(255, 255, 255)
        # Blue background
        tc = cell._tc
        tcPr = tc.get_or_add_tcPr()
        shd = OxmlElement('w:shd')
        shd.set(qn('w:val'), 'clear')
        shd.set(qn('w:color'), 'auto')
        shd.set(qn('w:fill'), '1F4E79')
        tcPr.append(shd)
    # Data rows
    for ri, row in enumerate(rows):
        drow = t.rows[ri+1]
        for ci, val in enumerate(row):
            drow.cells[ci].text = str(val)
        if ri % 2 == 1:
            for ci in range(len(headers)):
                tc = drow.cells[ci]._tc
                tcPr = tc.get_or_add_tcPr()
                shd = OxmlElement('w:shd')
                shd.set(qn('w:val'), 'clear')
                shd.set(qn('w:color'), 'auto')
                shd.set(qn('w:fill'), 'D6E4F0')
                tcPr.append(shd)
    if col_widths:
        for i, w in enumerate(col_widths):
            for row in t.rows:
                row.cells[i].width = Cm(w)
    return t

def code_block(text):
    p = doc.add_paragraph()
    p.paragraph_format.left_indent = Cm(1)
    run = p.add_run(text)
    run.font.name = 'Courier New'
    run.font.size = Pt(9)
    run.font.color.rgb = RGBColor(0, 70, 127)
    # Light grey background via paragraph shading
    pPr = p._p.get_or_add_pPr()
    shd = OxmlElement('w:shd')
    shd.set(qn('w:val'), 'clear')
    shd.set(qn('w:color'), 'auto')
    shd.set(qn('w:fill'), 'F0F4F8')
    pPr.append(shd)
    return p

# ════════════════════════════════════════════════════════════════════════
# TITLE PAGE
# ════════════════════════════════════════════════════════════════════════
doc.add_paragraph()
title = doc.add_paragraph()
title.alignment = WD_ALIGN_PARAGRAPH.CENTER
run = title.add_run('YÊU CẦU DỮ LIỆU BỆNH NHÂN\nCHO HỆ THỐNG CLINICAL COPILOT RAG')
run.bold = True
run.font.size = Pt(20)
run.font.color.rgb = RGBColor(31, 78, 121)

sub = doc.add_paragraph()
sub.alignment = WD_ALIGN_PARAGRAPH.CENTER
run2 = sub.add_run(f'Dự án: TKDClinic — Takeda Clinical Copilot\nNgày: {datetime.date.today().strftime("%d/%m/%Y")}')
run2.font.size = Pt(12)
run2.font.color.rgb = RGBColor(100, 100, 100)
run2.italic = True

doc.add_page_break()

# ════════════════════════════════════════════════════════════════════════
# 1. TỔNG QUAN
# ════════════════════════════════════════════════════════════════════════
heading('1. Tổng quan mục tiêu', 1, (31, 78, 121))
para(
    'Hệ thống Clinical Copilot sử dụng kỹ thuật RAG (Retrieval-Augmented Generation) để hỗ trợ '
    'bác sĩ tra cứu, gợi ý điều trị dựa trên lịch sử bệnh án thực tế. Để AI hoạt động hiệu quả, '
    'mỗi bệnh nhân cần được biểu diễn bằng MỘT vector embedding duy nhất chứa toàn bộ '
    'thông tin lâm sàng có thể truy vấn được.'
)

para('Nguyên tắc cốt lõi:', bold=True)
for item in [
    '✅  1 bệnh nhân = 1 chunk embedding (gộp toàn bộ lịch sử)',
    '✅  Ưu tiên nội dung text mô tả (triệu chứng, chẩn đoán, ghi chú bác sĩ)',
    '✅  Loại bỏ trường kỹ thuật thuần túy (mã khóa, timestamp hệ thống, file path)',
    '✅  Gộp từ nhiều database nếu cùng patient_id',
]:
    para(item)

# ════════════════════════════════════════════════════════════════════════
# 2. ĐÁNH GIÁ HIỆN TRẠNG
# ════════════════════════════════════════════════════════════════════════
doc.add_page_break()
heading('2. Đánh giá hiện trạng các Database', 1, (31, 78, 121))

heading('2.1  Database Depp (SQL Server — Quản lý đặt lịch)', 2)
table_with_header(
    ['Bảng', 'Trường hữu ích cho RAG', 'Trường bỏ qua', 'Đánh giá'],
    [
        ['reservation_tbl', 'reservation_date, healing_cd, healing_status, memo, doctor_cd', 'reservation_index, chair_no, free_index, cancel_kubun', '⚠️ Trung bình — thiếu mô tả lâm sàng'],
        ['patient_tbl', 'patient_name, patient_sex, patient_birthday, patient_remarks, memo', 'patient_mail_*, patient_lineid, create_date, del_flg', '✅ Cần thiết — demographics'],
        ['healing_tbl', 'healing_name, healing_name_dsp', 'healing_difficulty, healing_interval_*', '✅ Cần — tên thủ thuật'],
        ['staff_tbl', 'staff_name, staff_name_dsp', 'staff_phone_no, staff_address, create_date', '✅ Cần — tên bác sĩ'],
        ['patient_nexthealing_tbl', 'next_healing thông tin tái khám', '—', '🔵 Bổ sung — kế hoạch điều trị tiếp theo'],
    ],
    col_widths=[3.5, 6, 5, 4.5]
)

doc.add_paragraph()
heading('2.2  Database Karte (SQL Server — Bệnh án điện tử)', 2)
para('⚠️  PatientKarteInfoTbls lưu đường dẫn file PDF/ảnh, cột remark toàn NULL. Dữ liệu text không có sẵn trong DB. Giải pháp: upload file PDF trực tiếp vào hệ thống qua tính năng "Upload tài liệu".', italic=True)

doc.add_paragraph()
heading('2.3  Database Mieruka (SQL Server — Thống kê)', 2)
para('❌  Toàn bộ là dữ liệu BI/analytics (doanh số, KPI, tỷ lệ recall). Không có giá trị cho RAG lâm sàng.', italic=True)

doc.add_paragraph()
heading('2.4  Database treatment_plan (MySQL — Phác đồ & Bệnh án)', 2)
table_with_header(
    ['Bảng', 'Trường hữu ích cho RAG', 'Đánh giá'],
    [
        ['medical_records', 'chief_complaint_memo, comment, authorize_comment, whole_body_disease, memo', '🌟 Cao nhất — text lâm sàng thực sự'],
        ['diagnosis_master', 'name (tên chẩn đoán)', '✅ Cần — giải mã diagnosis_id'],
        ['treatment_plans + page_one → page_five', 'title, content từng trang phác đồ', '✅ Cần — lộ trình điều trị'],
        ['medical_assessments', 'nội dung đánh giá định kỳ', '🔵 Bổ sung'],
        ['label_master + assessment_labels', 'nhãn phân loại bệnh lý', '🔵 Bổ sung'],
    ],
    col_widths=[5, 7.5, 4]
)

# ════════════════════════════════════════════════════════════════════════
# 3. CẤU TRÚC DỮ LIỆU LÝ TƯỞNG MỖI BỆNH NHÂN
# ════════════════════════════════════════════════════════════════════════
doc.add_page_break()
heading('3. Cấu trúc dữ liệu lý tưởng cho 1 bệnh nhân', 1, (31, 78, 121))
para('Sau khi gộp từ tất cả nguồn, mỗi bệnh nhân cần đủ các nhóm thông tin sau:')

table_with_header(
    ['Nhóm', 'Thông tin cần có', 'Nguồn', 'Bắt buộc'],
    [
        ['📋 Hồ sơ cơ bản', 'Tên, ngày sinh, giới tính, ngày bắt đầu điều trị', 'Depp / patient_tbl', '✅'],
        ['🏥 Tiền sử bệnh', 'Bệnh nền toàn thân, ghi chú hồ sơ bệnh nhân', 'Depp / patient_tbl.memo\ntreatment_plan / medical_records.whole_body_disease', '✅'],
        ['🦷 Lịch sử điều trị', 'Ngày khám, tên thủ thuật, mô tả, kết quả, tên bác sĩ', 'Depp / reservation_tbl + healing_tbl + staff_tbl', '✅'],
        ['🔬 Chẩn đoán lâm sàng', 'Lý do khám chính, chẩn đoán bệnh lý, nhận xét bác sĩ', 'treatment_plan / medical_records + diagnosis_master', '🌟 Quan trọng nhất'],
        ['📝 Phác đồ điều trị', 'Kế hoạch điều trị chi tiết, lộ trình, cam kết', 'treatment_plan / treatment_plans page_1-5', '✅'],
        ['📊 Yếu tố nguy cơ', 'Risk factor D/P/M, chỉ số viêm, đánh giá định kỳ', 'treatment_plan / medical_records', '🔵 Bổ sung'],
        ['🔄 Kế hoạch tái khám', 'Thủ thuật tiếp theo được chỉ định', 'Depp / patient_nexthealing_tbl', '🔵 Bổ sung'],
    ],
    col_widths=[4, 6.5, 4.5, 2.5]
)

# ════════════════════════════════════════════════════════════════════════
# 4. SQL QUERIES ĐỀ XUẤT
# ════════════════════════════════════════════════════════════════════════
doc.add_page_break()
heading('4. SQL Queries đề xuất', 1, (31, 78, 121))

heading('4.1  Connection 1 — SQL Server (Depp)', 2)
para('Kết nối: sqlserver:1433 / Database: Depp / User: sa')
para('PatientIdCol: patient_id   |   Mapping: gộp tất cả theo patient_id')

code_block("""SELECT
    CAST(r.patient_no AS NVARCHAR)   AS patient_id,
    RTRIM(p.patient_name)            AS ten_benh_nhan,
    p.patient_birthday               AS ngay_sinh,
    CASE p.patient_sex
        WHEN '1' THEN N'Nam'
        WHEN '2' THEN N'Nữ'
        ELSE p.patient_sex END       AS gioi_tinh,
    RTRIM(p.patient_remarks)         AS ghi_chu_ho_so,
    p.memo                           AS tien_su_benh,
    r.reservation_date               AS ngay_kham,
    RTRIM(h.healing_name)            AS ten_thu_thuat,
    RTRIM(h.healing_name_dsp)        AS mo_ta_thu_thuat,
    r.healing_status                 AS ket_qua,
    RTRIM(s.staff_name)              AS bac_si,
    r.memo                           AS ghi_chu_luot_kham
FROM [Depp].dbo.reservation_tbl r
JOIN  [Depp].dbo.healing_tbl  h  ON r.healing_cd   = h.healing_cd
LEFT JOIN [Depp].dbo.patient_tbl  p  ON r.patient_no   = p.patient_no
                                     AND p.del_flg = 0
LEFT JOIN [Depp].dbo.staff_tbl    s  ON r.doctor_cd    = s.staff_cd
WHERE r.patient_no    IS NOT NULL
  AND r.healing_status IS NOT NULL
ORDER BY r.patient_no, r.reservation_date""")

doc.add_paragraph()
heading('4.2  Connection 2 — MySQL (treatment_plan) — Ưu tiên cao nhất', 2)
para('Kết nối: [host MySQL] / Database: treatment_plan / PatientIdCol: patient_id')

code_block("""SELECT
    mr.patient_id,
    mr.chief_complaint_memo           AS ly_do_kham_chinh,
    dm.name                           AS chan_doan,
    mr.comment                        AS nhan_xet_bac_si,
    mr.authorize_comment              AS chi_dao_phe_duyet,
    mr.whole_body_disease             AS benh_toan_than,
    mr.risk_factor_d                  AS nguy_co_rang,
    mr.risk_factor_p                  AS nguy_co_nuou,
    mr.risk_factor_m                  AS nguy_co_khac,
    mr.inflammation_index             AS chi_so_viem,
    mr.status                         AS trang_thai_ho_so,
    mr.memo                           AS ghi_chu,
    tp.title                          AS ten_phac_do,
    p1.content                        AS phac_do_trang_1,
    p2.content                        AS phac_do_trang_2,
    p3.content                        AS phac_do_trang_3
FROM medical_records mr
LEFT JOIN diagnosis_master              dm ON mr.diagnosis_id    = dm.id
LEFT JOIN treatment_plans               tp ON mr.patient_id      = tp.patient_id
LEFT JOIN register_treatment_plan_page_one  p1 ON tp.id = p1.treatment_plan_id
LEFT JOIN register_treatment_plan_page_two  p2 ON tp.id = p2.treatment_plan_id
LEFT JOIN register_treatment_plan_page_three p3 ON tp.id = p3.treatment_plan_id
WHERE mr.patient_id IS NOT NULL
ORDER BY mr.patient_id, mr.importer_id_created_at""")

# ════════════════════════════════════════════════════════════════════════
# 5. FORMAT NỘI DUNG SAU GỘP
# ════════════════════════════════════════════════════════════════════════
doc.add_page_break()
heading('5. Format nội dung embedding mỗi bệnh nhân', 1, (31, 78, 121))
para('Sau khi gộp tất cả lần khám, mỗi bệnh nhân sẽ được lưu dưới dạng:')

code_block("""Bệnh nhân: 山田 太郎 | Ngày sinh: 19850315 | Giới tính: Nam
Tiền sử: Cao huyết áp, dị ứng Penicillin
Bệnh toàn thân: Tiểu đường type 2

Lần 1 (20200101): Thủ thuật: 歯周治療 (Điều trị nha chu). Bác sĩ: 田中. Kết quả: B.
Lần 2 (20200215): Thủ thuật: 根管治療 (Điều trị tủy). Bác sĩ: 田中. Kết quả: C.
...

Chẩn đoán: Viêm nha chu mãn tính
Lý do khám: Đau nhức răng hàm trái, chảy máu chân răng
Nhận xét bác sĩ: Cần theo dõi tái phát mỗi 3 tháng
Phác đồ: Giai đoạn 1 - vệ sinh răng miệng chuyên sâu...""")

para('→ Khi AI nhận câu hỏi "Bệnh nhân X có tiền sử gì?" hoặc "Gợi ý điều trị cho viêm nha chu", hệ thống sẽ tìm vector gần nhất và trả về đúng bệnh nhân/phác đồ liên quan.', italic=True)

# ════════════════════════════════════════════════════════════════════════
# 6. ROADMAP
# ════════════════════════════════════════════════════════════════════════
doc.add_page_break()
heading('6. Lộ trình tích hợp', 1, (31, 78, 121))

table_with_header(
    ['Bước', 'Hành động', 'Nguồn dữ liệu', 'Ưu tiên'],
    [
        ['1', 'Kết nối SQL Server Depp, chạy query 4.1, sync bệnh nhân', 'Depp — reservation + patient + healing + staff', '🔴 Ngay'],
        ['2', 'Upload PDF bệnh án Karte (scan/export từ hệ thống)', 'Karte — file PDF qua tính năng Upload', '🔴 Ngay'],
        ['3', 'Kết nối MySQL treatment_plan, chạy query 4.2', 'treatment_plan — medical_records + diagnosis', '🟡 Cao'],
        ['4', 'Gộp patient_id giữa Depp và treatment_plan', 'Cross-DB: patient_no ↔ patient_id', '🟡 Cao'],
        ['5', 'Thêm yếu tố nguy cơ và assessment vào embedding', 'treatment_plan — risk_factor, assessment_labels', '🟢 Trung bình'],
        ['6', 'Tự động re-sync định kỳ (daily/weekly)', 'Tất cả DB', '🟢 Sau'],
    ],
    col_widths=[1, 6, 5, 2.5]
)

# ════════════════════════════════════════════════════════════════════════
# SAVE
# ════════════════════════════════════════════════════════════════════════
out_path = r'd:\AI-tool\Yeu_Cau_Du_Lieu_BenhNhan_ClinicalCopilot.docx'
doc.save(out_path)
print(f'Saved: {out_path}')
