# CFG-01 — Cấu hình khởi tạo

Ngày: 2026-12-23. Owner: Codex / phiên khởi tạo. Branch/base/head: chưa có Git.
Reviewer: Codex self-review cho bootstrap tài liệu; chưa có reviewer độc lập.

## Kết quả

Tạo AGENTS.md và CLAUDE.md với cùng checklist thủ tục và cùng quy tắc chung; tạo kiến trúc, checklist tiến độ duy nhất, quy trình nhận task/phân quyền file/worktree/review/handoff, template và validator. Không khởi chạy agent, tạo Git remote hoặc sửa repo tham khảo.

Nguồn tham khảo đăng nhập được đọc trực tiếp trong hai checkout local ở `docs/ARCHITECTURE.md`. Luồng hiện có dùng CSRF, credential và cookie session; chưa port hoặc chạy đăng nhập. Công cụ web không truy cập được Redmine công ty.

## Bằng chứng

| Kiểm tra | Lệnh / môi trường | Kết quả |
| --- | --- | --- |
| Cấu hình tài liệu | `python3 scripts/check_project_config.py` | PASS: 9 documents, matching agent procedures, local links, 17 tasks and acyclic dependencies |
| Ứng dụng / DMG / EXE / web | Chưa scaffold | Chưa build, chưa test runtime |
| Live Redmine | Web fetch đến URL công ty | Không truy cập được; chưa xác minh phiên |

## Bước tiếp theo

Chỉ định coordinator và kênh nhận việc theo OPS-01, rồi triển khai song song discovery, foundation, UX và contract. Các path mã nguồn kiến trúc chưa tồn tại. Việc kiểm tra docs không chứng minh orchestration tự động hoặc ứng dụng đã hoạt động.
