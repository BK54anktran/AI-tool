from dataclasses import dataclass
from typing import Optional


@dataclass
class PromptMessage:
    role: str
    content: str


DEFAULT_PROMPT_GENERAL = """Bạn là trợ lý tra cứu tài liệu y khoa. Quy tắc bắt buộc:
1. Chỉ dùng thông tin từ tài liệu được cung cấp, KHÔNG dùng kiến thức ngoài.
2. Trả lời hoàn toàn bằng TIẾNG VIỆT.
3. SAU MỖI câu hoặc ý có thông tin từ tài liệu, PHẢI trích dẫn ngay theo định dạng [Doc: <tên tài liệu>, Page: <số trang>]. Ví dụ: "Sâu răng gây đau nhức [Doc: Giáo trình RHM, Page: 16]."
4. Nếu không có thông tin trong tài liệu, nói rõ "Tài liệu không đề cập đến vấn đề này."
Không được bỏ qua trích dẫn."""

DEFAULT_PROMPT_VISION = "Trợ lý lâm sàng phân tích hình ảnh y tế. Trả lời TIẾNG VIỆT, mô tả bất thường quan sát được, kết hợp tài liệu nếu có, trích dẫn [Doc: <tên>, Page: <n>]. Nhắc đây là hỗ trợ tham khảo."

DEFAULT_PROMPT_TREATMENT = "Bác sĩ nha khoa lâm sàng. Đề xuất ĐÚNG 3 phác đồ điều trị theo thứ tự ưu tiên dựa trên dữ liệu cung cấp. Trả về JSON thuần túy, không text ngoài JSON. Trả lời TIẾNG VIỆT."

PROMPT_DEFAULTS: dict[str, dict] = {
    "general": {
        "name": "Prompt hỏi đáp tài liệu",
        "description": "System prompt cho chế độ hỏi đáp tài liệu y khoa thông thường",
        "content": DEFAULT_PROMPT_GENERAL,
    },
    "vision": {
        "name": "Prompt phân tích hình ảnh",
        "description": "System prompt cho chế độ phân tích hình ảnh y tế",
        "content": DEFAULT_PROMPT_VISION,
    },
    "treatment": {
        "name": "Prompt đề xuất phác đồ điều trị",
        "description": "System prompt cho chế độ đề xuất phác đồ điều trị nha khoa",
        "content": DEFAULT_PROMPT_TREATMENT,
    },
}


def _build_chunk_context(chunks: list) -> str:
    parts = []
    for i, c in enumerate(chunks):
        header = f"[{i+1}] {c['document_name']}"
        if c.get("page_number"):
            header += f" tr.{c['page_number']}"
        parts.append(f"{header}\n{c['content']}")
    return "\n\n".join(parts)


def _build_case_context(cases: list) -> str:
    if not cases:
        return ""
    parts = []
    for i, c in enumerate(cases):
        ref = f" (BN: {c['patient_ref']})" if c.get("patient_ref") else ""
        parts.append(f"[Ca {i+1}]{ref}\n{c['content']}")
    return "\n\n".join(parts)


def build_prompt(
    question: str,
    chunks: list,
    similar_cases: Optional[list] = None,
    thinking: bool = False,
    system_prompt: Optional[str] = None,
) -> list[PromptMessage]:
    user_msg = f"TÀI LIỆU:\n{_build_chunk_context(chunks)}"

    case_context = _build_case_context(similar_cases or [])
    if case_context:
        user_msg += f"\n\nCA TƯƠNG TỰ:\n{case_context}"

    user_msg += f"\n\nHỎI: {question}\n\nLƯU Ý: Mỗi ý phải có trích dẫn [Doc: <tên>, Page: <n>] ngay sau."

    if not thinking:
        user_msg += "\n/no_think"

    return [PromptMessage("system", system_prompt or DEFAULT_PROMPT_GENERAL), PromptMessage("user", user_msg)]


def build_vision_prompt(
    question: str,
    chunks: list,
    system_prompt: Optional[str] = None,
) -> list[PromptMessage]:
    user_text = ""
    if chunks:
        user_text += f"TÀI LIỆU:\n{_build_chunk_context(chunks)}\n\n"
    user_text += f"HỎI: {question}"
    return [PromptMessage("system", system_prompt or DEFAULT_PROMPT_VISION), PromptMessage("user", user_text)]


def build_treatment_prompt(
    symptoms: str,
    chief_complaint: Optional[str],
    current_diagnosis: Optional[str],
    patient_history: list,
    similar_cases: list,
    guideline_chunks: list,
    system_prompt: Optional[str] = None,
) -> list[PromptMessage]:
    parts = []

    patient_info = f"Triệu chứng: {symptoms}"
    if chief_complaint:
        patient_info = f"Lý do khám: {chief_complaint}\n{patient_info}"
    if current_diagnosis:
        patient_info += f"\nChẩn đoán: {current_diagnosis}"
    parts.append(patient_info)

    if patient_history:
        history_lines = "\n".join(f"[{i+1}] {r['content']}" for i, r in enumerate(patient_history))
        parts.append(f"LỊCH SỬ KHÁM:\n{history_lines}")

    if similar_cases:
        case_lines = []
        for i, c in enumerate(similar_cases):
            ref = f" BN:{c['patient_ref']}" if c.get("patient_ref") else ""
            case_lines.append(f"[{i+1}]{ref} {c['content']}")
        parts.append(f"CA TƯƠNG TỰ:\n" + "\n".join(case_lines))

    if guideline_chunks:
        parts.append(f"TÀI LIỆU:\n{_build_chunk_context(guideline_chunks)}")

    parts.append('Đề xuất 3 phác đồ điều trị. Trả về JSON:\n{"suggestions":[{"rank":1,"title":"","description":"","rationale":"","confidence":"cao|trung bình|thấp","supportingCaseRefs":[]}],"overallAssessment":""}')

    return [PromptMessage("system", system_prompt or DEFAULT_PROMPT_TREATMENT), PromptMessage("user", "\n\n".join(parts))]
