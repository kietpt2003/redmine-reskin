# SCORE-01 — Bàn giao Codex / phiên đề xuất thuật toán

Thời gian UTC: 2026-12-25T04:04:11Z.
Branch: `task/SCORE-01-rule-based-issue-advisor`.
Workspace: `/Volumes/KINGSTON/SOURCE/redmine-reskin`.
Base/head lúc bàn giao: `371472e1ab351f11c160eb5412ace826ed36c708`; thay đổi tài liệu chưa commit.
Reviewer: chưa chỉ định; implementer đã tự kiểm tra tài liệu, chờ review, không đánh dấu DONE.

## Kết quả và file

- [Thiết kế thuật toán](../design/ISSUE-ADVISOR-ALGORITHM.md): điểm ưu tiên 0–100 từ deadline, priority, thời gian chưa tiến triển, dependency và estimate; khoảng điểm khi thiếu nguồn; hàng thực thi/gỡ chặn; luật sub-task, tiến độ và log time có giải thích. Không dùng model AI.
- [Task/phạm vi](../tasks/SCORE-01.md) và file handoff này.
- [Checklist chung](../../PROJECT-CHECKLIST.md): thêm SCORE-01, trạng thái REVIEW, không sửa phân công các task khác.

Checkout nhánh mới ở workspace hiện tại theo chỉ dẫn trực tiếp của chủ dự án; không tạo worktree. Workspace sạch trước khi checkout. Không thay đổi application code, manifest, dependency, contract hoặc dữ liệu Redmine.

## Bằng chứng

| Kiểm tra | Lệnh / môi trường | Kết quả |
| --- | --- | --- |
| Quy tắc tài liệu | `npm run check:docs` | PASS; entrypoint đồng bộ, 19 task, dependency không chu trình |
| Link tài liệu SCORE-01 | Python kiểm tra Markdown local targets trong 3 file SCORE-01 và checklist | PASS; file đích tồn tại |
| Phép tính minh họa | Python Decimal, round-half-up | PASS; A=73.8, B=36.5, A thiếu P=55.0–80.0; coverage 75%; estimate con 8h+4h=12h; log nháp 1.5h |
| Khoảng trắng và phạm vi | `git diff --check`, `git status --short --branch` | PASS; chỉ các tài liệu thuộc phạm vi trên nhánh SCORE-01 |

Kiểm tra link/phép tính dùng snippet tạm trong phiên, không thêm test hoặc script vào repo. Đây là kiểm chứng docs/static; chưa phải kiểm thử engine, build UI/Rust/Worker hay live Redmine.

## Giới hạn và bước tiếp theo

Các trọng số/ngưỡng là đề xuất ban đầu. Reviewer cần đánh giá cách tách hàng, mapping workflow/priority, ngưỡng coverage, remaining estimate và đối chiếu giờ; xác nhận đây là hỗ trợ ưu tiên công việc, không chấm năng lực người dùng.

Khi triển khai cần khảo sát dữ liệu và quyền Redmine thật, cấp owner cho contract/adapter Rust và Worker, fixture chung cho hai runtime, UI dùng transport chung. Timer/ledger là đầu vào tương lai; hiện không giả định đã có. Không tự tạo issue/sub-task hoặc log time từ thiết kế này.
