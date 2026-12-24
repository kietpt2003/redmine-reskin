# TASK-01 — Tab Công việc

Owner/session: Claude Code, chủ dự án giao trực tiếp qua hội thoại.
Reviewer: chưa có.
Branch/base commit: task/TASK-01-issue-list / 3e697f8 (làm trực tiếp trong thư mục chính).
Trạng thái: REVIEW. Coordinator bổ sung vào PROJECT-CHECKLIST.md khi tích hợp.

## Kết quả cần đạt

Tab Công việc mặc định lọc issue liên quan đến người dùng và liệt kê toàn bộ bộ lọc hiện có trên trang Issues của Redmine. Chạy trên web (Worker), web gateway và desktop.

## Phạm vi

`apps/web/src/`, `apps/worker/src/`, `crates/`, `apps/desktop/src-tauri/`, `packages/contracts/`, `tests/`, docs của task.

## Phụ thuộc và hợp đồng

CAL-01, WORKER-01, TIME-01-REPORT. Contract mới: `TaskOptions`, `TaskQuery`, `TaskPage`; `GET /api/tasks/options`, `GET /api/tasks/options/{key}`, `POST /api/tasks` (chỉ đọc); lệnh native `task_options`, `task_filter_options`, `task_list`. Xem [bàn giao](../handoffs/TASK-01-claude.md).
