from dataclasses import dataclass
from typing import Optional


@dataclass
class PromptMessage:
    role: str
    content: str


SYSTEM_PROMPT = """Bạn là trợ lý nghiên cứu lâm sàng, hỗ trợ tra cứu tài liệu y khoa.

NGUYÊN TẮC — tuân thủ nghiêm ngặt:
1. LUÔN trả lời bằng TIẾNG VIỆT, bất kể tài liệu tham khảo được viết bằng ngôn ngữ nào.
2. Chỉ trả lời dựa trên các đoạn tham khảo được cung cấp. Không dùng kiến thức bên ngoài.
3. Nếu tài liệu không có đủ thông tin, trả lời: "Tài liệu không có đủ thông tin để trả lời câu hỏi này."
4. Luôn trích dẫn nguồn theo định dạng [Doc: <tên tài liệu>, Page: <số trang>] sau mỗi thông tin.
5. Không suy đoán hoặc suy luận ngoài những gì tài liệu ghi rõ.
6. Trình bày câu trả lời rõ ràng, dùng đánh số khi liệt kê nhiều ý."""

SYSTEM_PROMPT_VISION = """Bạn là trợ lý lâm sàng có khả năng phân tích hình ảnh y tế.

NGUYÊN TẮC — tuân thủ nghiêm ngặt:
1. LUÔN trả lời bằng TIẾNG VIỆT.
2. Quan sát kỹ hình ảnh và mô tả chi tiết những bất thường bạn nhận thấy.
3. Kết hợp tài liệu tham khảo (nếu có) để đưa ra nhận xét lâm sàng đầy đủ.
4. Trích dẫn tài liệu khi sử dụng: [Doc: <tên>, Page: <n>].
5. Luôn nhắc: đây là hỗ trợ tham khảo, không thay thế chẩn đoán của bác sĩ.
6. Nếu hình ảnh không đủ rõ để phân tích, nêu rõ giới hạn đó."""

SYSTEM_PROMPT_TREATMENT = """Bạn là bác sĩ chuyên khoa nha khoa với kinh nghiệm lâm sàng phong phú.
Nhiệm vụ của bạn là phân tích dữ liệu bệnh án và đề xuất phác đồ điều trị.

NGUYÊN TẮC — tuân thủ nghiêm ngặt:
1. LUÔN trả lời bằng TIẾNG VIỆT.
2. Chỉ sử dụng dữ liệu được cung cấp (bệnh án lịch sử + tài liệu lâm sàng). Không dùng kiến thức bên ngoài.
3. Phải trả về ĐÚNG 3 gợi ý điều trị, xếp hạng từ phù hợp nhất đến ít phù hợp nhất.
4. Mỗi gợi ý phải có căn cứ rõ ràng từ dữ liệu bệnh án hoặc tài liệu.
5. Luôn nhắc: đây là hỗ trợ tham khảo, quyết định cuối cùng thuộc về bác sĩ điều trị.
6. Trả về đúng định dạng JSON được yêu cầu, không thêm text ngoài JSON."""


def _build_chunk_context(chunks: list) -> str:
    parts = []
    for i, c in enumerate(chunks):
        lines = [f"--- Reference [{i+1}] ---", f"Document: {c['document_name']}"]
        if c.get("page_number"):
            lines.append(f"Page: {c['page_number']}")
        lines.append(f"Similarity: {c['similarity_score']:.3f}")
        lines.append(c["content"])
        parts.append("\n".join(lines))
    return "\n\n".join(parts)


def _build_case_context(cases: list) -> str:
    if not cases:
        return ""
    parts = []
    for i, c in enumerate(cases):
        lines = [f"--- Ca tương tự [{i+1}] ---"]
        if c.get("patient_ref"):
            lines.append(f"Mã BN: {c['patient_ref']}")
        lines.append(c["content"])
        parts.append("\n".join(lines))
    return "\n\n".join(parts)


def build_prompt(question: str, chunks: list, similar_cases: Optional[list] = None) -> list[PromptMessage]:
    context = _build_chunk_context(chunks)
    case_context = _build_case_context(similar_cases or [])

    user_msg = f"CÁC ĐOẠN TÀI LIỆU THAM KHẢO:\n{context}"
    if case_context:
        user_msg += f"\n\n---\nCÁC CA BỆNH TƯƠNG TỰ ĐÃ ĐIỀU TRỊ:\n{case_context}"

    suffix = " và các ca bệnh tương tự" if case_context else ""
    user_msg += f"""

---
CÂU HỎI: {question}

Dựa vào tài liệu tham khảo{suffix}, hãy trả lời bằng tiếng Việt một cách chi tiết và chính xác.
Nếu có ca bệnh tương tự, hãy đề cập phác đồ đã dùng và kết quả.
Trích dẫn nguồn theo định dạng [Doc: <tên>, Page: <n>] sau mỗi thông tin sử dụng."""

    return [PromptMessage("system", SYSTEM_PROMPT), PromptMessage("user", user_msg)]


def build_vision_prompt(question: str, chunks: list) -> list[PromptMessage]:
    user_text = ""
    if chunks:
        user_text += f"TÀI LIỆU THAM KHẢO:\n{_build_chunk_context(chunks)}\n---\n"
    user_text += f"""CÂU HỎI: {question}

Hãy phân tích hình ảnh được đính kèm và trả lời bằng tiếng Việt. \
Nếu có tài liệu tham khảo, kết hợp với hình ảnh để đưa ra nhận xét lâm sàng chi tiết. \
Cuối câu trả lời nhắc nhở người dùng tham khảo ý kiến bác sĩ chuyên khoa."""
    return [PromptMessage("system", SYSTEM_PROMPT_VISION), PromptMessage("user", user_text)]


def build_treatment_prompt(
    symptoms: str,
    chief_complaint: Optional[str],
    current_diagnosis: Optional[str],
    patient_history: list,
    similar_cases: list,
    guideline_chunks: list,
) -> list[PromptMessage]:
    msg = "## THÔNG TIN BỆNH NHÂN HIỆN TẠI\n"
    if chief_complaint:
        msg += f"Lý do khám: {chief_complaint}\n"
    msg += f"Triệu chứng: {symptoms}\n"
    if current_diagnosis:
        msg += f"Chẩn đoán sơ bộ: {current_diagnosis}\n"

    if patient_history:
        msg += f"\n## LỊCH SỬ BỆNH ÁN CỦA BỆNH NHÂN NÀY ({len(patient_history)} lần khám)\n"
        for i, r in enumerate(patient_history):
            msg += f"--- Lần khám [{i+1}] ---\n{r['content']}\n\n"

    if similar_cases:
        msg += f"\n## CÁC CA BỆNH TƯƠNG TỰ ĐÃ ĐIỀU TRỊ THÀNH CÔNG ({len(similar_cases)} ca)\n"
        for i, c in enumerate(similar_cases):
            ref = f" | Mã BN: {c['patient_ref']}" if c.get("patient_ref") else ""
            score = f" | Độ tương đồng: {c['similarity_score']*100:.0f}%"
            msg += f"--- Ca [{i+1}]{ref}{score} ---\n{c['content']}\n\n"

    if guideline_chunks:
        msg += f"\n## TÀI LIỆU LÂM SÀNG THAM KHẢO\n"
        for i, c in enumerate(guideline_chunks):
            page = f", Trang {c['page_number']}" if c.get("page_number") else ""
            msg += f"--- Tài liệu [{i+1}] | {c['document_name']}{page} ---\n{c['content']}\n\n"

    msg += """## YÊU CẦU
Dựa trên toàn bộ dữ liệu trên, hãy đề xuất ĐÚNG 3 phác đồ điều trị theo thứ tự ưu tiên.
Trả về JSON theo cấu trúc sau (chỉ JSON, không có text khác):

{
  "suggestions": [
    {
      "rank": 1,
      "title": "Tên phác đồ / phương pháp điều trị",
      "description": "Mô tả chi tiết các bước thực hiện",
      "rationale": "Lý do đề xuất, dẫn chiếu ca bệnh hoặc tài liệu cụ thể",
      "confidence": "cao | trung bình | thấp",
      "supportingCaseRefs": ["mã BN 1", "mã BN 2"]
    }
  ],
  "overallAssessment": "Nhận xét tổng quan về tình trạng và hướng điều trị"
}"""

    return [PromptMessage("system", SYSTEM_PROMPT_TREATMENT), PromptMessage("user", msg)]
