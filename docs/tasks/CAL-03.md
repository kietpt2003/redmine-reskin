# CAL-03 — Calendar nhiều người và tên miền đăng nhập

Owner/session: Claude Code, chủ dự án giao trực tiếp qua hội thoại.
Reviewer: chưa có.
Branch/base commit: task/CAL-03-team-calendar / e85c74e (làm trực tiếp trong thư mục chính).
Trạng thái: REVIEW. Coordinator bổ sung vào PROJECT-CHECKLIST.md khi tích hợp.

## Kết quả cần đạt

- Ô tên đăng nhập có sẵn `@estuary.solutions`, người dùng chỉ nhập phần phía trước.
- Calendar giữ nguyên cách hiển thị của mình và thêm chế độ xem nhiều người với toàn bộ bộ lọc time log của Redmine.

## Phạm vi

`apps/web/src/`, `apps/worker/src/`, `crates/`, `apps/desktop/src-tauri/`, `packages/contracts/`, `tests/`, docs của task.

## Phụ thuộc và hợp đồng

CAL-02, TASK-01, TIME-01-REPORT. Contract mới: `TeamQuery`, `TeamEntries`, `IssueLookup`; `GET /api/team/options`, `POST /api/team`, `POST /api/team/issues` (chỉ đọc); lệnh native `team_options`, `team_entries`, `team_issues`. `GET /api/calendar` không đổi. Xem [bàn giao](../handoffs/CAL-03-claude.md).
