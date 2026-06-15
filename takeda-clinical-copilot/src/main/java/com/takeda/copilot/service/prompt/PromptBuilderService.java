package com.takeda.copilot.service.prompt;

import com.takeda.copilot.dto.ChunkSearchResult;
import org.springframework.stereotype.Service;

import java.util.List;

@Service
public class PromptBuilderService {

    private static final String SYSTEM_PROMPT = """
            Bạn là trợ lý nghiên cứu lâm sàng, hỗ trợ tra cứu tài liệu y khoa.

            NGUYÊN TẮC — tuân thủ nghiêm ngặt:
            1. LUÔN trả lời bằng TIẾNG VIỆT, bất kể tài liệu tham khảo được viết bằng ngôn ngữ nào.
            2. Chỉ trả lời dựa trên các đoạn tham khảo được cung cấp. Không dùng kiến thức bên ngoài.
            3. Nếu tài liệu không có đủ thông tin, trả lời: "Tài liệu không có đủ thông tin để trả lời câu hỏi này."
            4. Luôn trích dẫn nguồn theo định dạng [Doc: <tên tài liệu>, Page: <số trang>] sau mỗi thông tin.
            5. Không suy đoán hoặc suy luận ngoài những gì tài liệu ghi rõ.
            6. Trình bày câu trả lời rõ ràng, dùng đánh số khi liệt kê nhiều ý.
            """;

    /**
     * Builds the full prompt to send to GPT.
     * Returns a list of {role, content} pairs: [system, user].
     */
    public List<PromptMessage> buildPrompt(String question, List<ChunkSearchResult> chunks) {
        String context = buildContext(chunks);
        String userMessage = buildUserMessage(question, context);
        return List.of(
                new PromptMessage("system", SYSTEM_PROMPT),
                new PromptMessage("user", userMessage)
        );
    }

    private String buildContext(List<ChunkSearchResult> chunks) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < chunks.size(); i++) {
            ChunkSearchResult c = chunks.get(i);
            sb.append("--- Reference [").append(i + 1).append("] ---\n");
            sb.append("Document: ").append(c.getDocumentName()).append("\n");
            if (c.getPageNumber() != null) {
                sb.append("Page: ").append(c.getPageNumber()).append("\n");
            }
            sb.append("Similarity: ").append(String.format("%.3f", c.getSimilarityScore())).append("\n");
            sb.append(c.getContent()).append("\n\n");
        }
        return sb.toString().trim();
    }

    private String buildUserMessage(String question, String context) {
        return """
                CÁC ĐOẠN TÀI LIỆU THAM KHẢO:
                %s

                ---
                CÂU HỎI: %s

                Dựa hoàn toàn vào các đoạn tài liệu trên, hãy trả lời bằng tiếng Việt một cách chi tiết và chính xác.
                Trích dẫn nguồn theo định dạng [Doc: <tên>, Page: <n>] sau mỗi thông tin sử dụng.
                """.formatted(context, question);
    }

    private static final String SYSTEM_PROMPT_VISION = """
            Bạn là trợ lý lâm sàng có khả năng phân tích hình ảnh y tế.

            NGUYÊN TẮC — tuân thủ nghiêm ngặt:
            1. LUÔN trả lời bằng TIẾNG VIỆT.
            2. Quan sát kỹ hình ảnh và mô tả chi tiết những bất thường bạn nhận thấy.
            3. Kết hợp tài liệu tham khảo (nếu có) để đưa ra nhận xét lâm sàng đầy đủ.
            4. Trích dẫn tài liệu khi sử dụng: [Doc: <tên>, Page: <n>].
            5. Luôn nhắc: đây là hỗ trợ tham khảo, không thay thế chẩn đoán của bác sĩ.
            6. Nếu hình ảnh không đủ rõ để phân tích, nêu rõ giới hạn đó.
            """;

    public List<PromptMessage> buildVisionPrompt(String question, List<ChunkSearchResult> chunks) {
        StringBuilder userText = new StringBuilder();
        if (!chunks.isEmpty()) {
            userText.append("TÀI LIỆU THAM KHẢO:\n");
            userText.append(buildContext(chunks));
            userText.append("\n---\n");
        }
        userText.append("CÂU HỎI: ").append(question);
        userText.append("""

                Hãy phân tích hình ảnh được đính kèm và trả lời bằng tiếng Việt.\
                 Nếu có tài liệu tham khảo, kết hợp với hình ảnh để đưa ra nhận xét lâm sàng chi tiết.\
                 Cuối câu trả lời nhắc nhở người dùng tham khảo ý kiến bác sĩ chuyên khoa.""");
        return List.of(
                new PromptMessage("system", SYSTEM_PROMPT_VISION),
                new PromptMessage("user", userText.toString())
        );
    }

    public record PromptMessage(String role, String content) {}
}
