# SCORE-01 — Thuật toán gợi ý xử lý issue cá nhân

Owner/session: Codex / phiên 2026-12-25; chủ dự án giao trực tiếp trong hội thoại.
Điều phối: Codex, chỉ trong phạm vi SCORE-01 được giao; không đổi owner task khác.
Reviewer: chưa chỉ định; không tự đánh dấu DONE.
Branch: `task/SCORE-01-rule-based-issue-advisor`.
Workspace: `/Volumes/KINGSTON/SOURCE/redmine-reskin`, base `371472e1ab351f11c160eb5412ace826ed36c708`.
Trạng thái và heartbeat: xem [PROJECT-CHECKLIST.md](../../PROJECT-CHECKLIST.md).

## Kết quả cần đạt

Đề xuất thuật toán có thể tái lập, không dùng model AI: xếp ưu tiên các issue của user, phát hiện rủi ro và gợi ý sub-task/log time. Tài liệu phải có công thức, dữ liệu đầu vào, xử lý thiếu dữ liệu, ví dụ tính tay và điều kiện triển khai. Không chấm năng lực nhân viên hoặc suy ra giờ làm thực tế từ progress.

## Phạm vi được cấp

- [Thiết kế thuật toán](../design/ISSUE-ADVISOR-ALGORITHM.md).
- File task này và [handoff](../handoffs/SCORE-01-codex.md).
- Dòng điều phối và mục SCORE-01 trong checklist chung.

Theo chỉ dẫn trực tiếp của chủ dự án, checkout nhánh mới tại workspace hiện tại, không tạo `.worktrees`. Không sửa ứng dụng, dependency, manifest hoặc contract.

## Phụ thuộc và hợp đồng

Phụ thuộc CFG-01 cho quy trình tài liệu. Thiết kế dựa trên source và contract hiện có; các field chưa được adapter cung cấp được ghi rõ là đầu vào tương lai, không mặc định production hỗ trợ. Không đổi hợp đồng runtime hoặc gọi Redmine.

## Kiểm chứng dự kiến

Chạy `npm run check:docs`; kiểm tra link của các file mới, đồng bộ AGENTS/CLAUDE, diff và các phép tính trong ví dụ. Đây là kiểm chứng tài liệu/static, không phải test engine, build hay live API.
