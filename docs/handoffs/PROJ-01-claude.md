# PROJ-01 — Bàn giao Claude Code / tab Dự án

Thời gian UTC: 2026-12-23T14:52:14Z
Branch/worktree/base: feature/Project_Overview / workspace gốc / e31a9ac.
Reviewer: chưa có.

## Kết quả và file

- Mới: `apps/web/src/projects/`, `RedmineLink.tsx`, `issueTone.ts`; `crates/redmine-core/src/projects.rs`, `crates/redmine-client/src/projects.rs`; quyền Tauri `permissions/projects.toml`.
- Link issue và màu status tách khỏi `Calendar.tsx` để dùng chung, không đổi hành vi. JSON từ Redmine cho phép tối đa 16 MB mỗi phản hồi.

## Bằng chứng

| Kiểm tra | Lệnh | Kết quả |
| --- | --- | --- |
| Rust fixtures | cargo test --locked | 27/27 PASS |
| Static | cargo clippy --workspace --all-targets --locked -- -D warnings; typecheck; check:contracts; check:format; check:docs | PASS |
| Chrome mock | PLAYWRIGHT_PORT=5193 npm test | 27/27 PASS |

## Giới hạn và bước tiếp theo

- Chưa đọc cây dự án từ Redmine thật, chưa chạy app desktop thật.
- **Tích hợp DEPLOY-01:** `deploy/cloudflare/worker.mjs` ngắt `/api` sau 30 giây, còn explorer có thể mất tới khoảng 80 giây khi phạm vi rộng. Cần thống nhất thời gian chờ khi merge hai nhánh.
- "+ Subtask" mở form Redmine gốc. Chưa có form tạo issue trong app và kéo thả Quick Drafts như my-only-tool; hai phần này thuộc tab Task Creation.
