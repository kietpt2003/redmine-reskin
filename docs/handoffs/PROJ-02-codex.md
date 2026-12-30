# PROJ-02 — Bàn giao slider Projects

Owner: Codex. Thời gian UTC: 2026-12-29T08:33:30+00:00.
Branch/worktree/base: task/PROJ-02-month-slider / workspace gốc / 371472e. Thay đổi chưa commit.
Reviewer: chưa chỉ định. Trạng thái: REVIEW; chưa tích hợp main hoặc DONE.

## Thay đổi

- Slider số nguyên 1–12, mặc định 2, đi cùng checkbox Created. Nhãn thay đổi theo số tháng. Tắt checkbox bỏ createdSince và vô hiệu slider; bật lại dùng số tháng đã chọn.
- Giữ lựa chọn trong phiên của tài khoản khi chuyển tab như các filter còn lại.
- monthsAgo dùng ngày lịch local và giới hạn ngày theo tháng đích, bao gồm năm nhuận. API createdSince, Rust/Worker và desktop transport giữ hợp đồng hiện có.
- File: apps/web/src/projects/ProjectExplorer.tsx, tree.ts, projects.css; apps/web/src/i18n/en.ts và vi.ts; tests/browser/projects.spec.ts; docs/tasks/PROJ-02.md và dòng điều phối PROJECT-CHECKLIST.md.

## Kiểm chứng

- npm run typecheck: PASS.
- npm run build:web: PASS (sync contributors không truy cập mạng, dùng danh sách đã lưu).
- PLAYWRIGHT_PORT=5197 npm test -- tests/browser/projects.spec.ts: 13/13 Chrome mock tests PASS, gồm default 2 tháng, 1/12 tháng, giữ lựa chọn qua tab, bật/tắt, cuối tháng/năm nhuận, mobile không tràn và native transport regression.
- Chưa đọc Redmine thật, chưa chạy app desktop native; không ghi dữ liệu upstream.
- Chờ reviewer độc lập xác nhận rồi coordinator tích hợp. Bảo toàn thay đổi SCORE-01 chưa commit ở workspace gốc.
