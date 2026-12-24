# TIME-01-REPORT — Tab Thời gian theo Spent Time Report

Owner/session: Claude Code, chủ dự án giao trực tiếp qua hội thoại.
Reviewer: chưa có.
Branch/worktree/base commit: task/TIME-01-spent-time-report / .worktrees/time-report / 3cbfc27.
Trạng thái: REVIEW. Là phần report của TIME-01; coordinator bổ sung vào PROJECT-CHECKLIST.md khi tích hợp.

## Kết quả cần đạt

Tab Thời gian tạo báo cáo giống Spent Time Report của my-only-tool: chọn cột, nhóm, bộ lọc động và bảng giờ kèm tổng. Mặc định là giờ của người dùng trong tháng này, theo tháng và dự án. Chạy trên web (Worker), web gateway và desktop.

## Phạm vi

`apps/web/src/`, `apps/worker/src/`, `crates/`, `apps/desktop/src-tauri/`, `packages/contracts/`, `tests/`, docs của task.

## Phụ thuộc và hợp đồng

CAL-01, WORKER-01. Contract mới: `ReportOptions`, `ReportQuery`, `TimeReport`; `GET /api/reports/time/options`, `GET /api/reports/time/options/{key}`, `POST /api/reports/time` (chỉ đọc); lệnh native `report_options`, `report_filter_options`, `report_time`. Xem [bàn giao](../handoffs/TIME-01-REPORT-claude.md).
