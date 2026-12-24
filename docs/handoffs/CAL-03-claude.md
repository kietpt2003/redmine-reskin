# CAL-03 — Bàn giao Claude Code

Thời gian UTC: 2026-12-24
Branch/base/head: task/CAL-03-team-calendar / e85c74e / xem nhánh
Reviewer: chưa có

## Kết quả

- Đăng nhập: `@estuary.solutions` hiện sẵn trong ô và được ghép khi gửi. Dán cả địa chỉ thì phần tên miền không bị lặp; địa chỉ có tên miền khác được gửi nguyên văn.
- Calendar mở ra ở "Của tôi", hiển thị và API như cũ. "Nhiều người" có mọi bộ lọc trên trang time log của Redmine, trừ ngày vì tháng đang xem đã quyết định. Nút "Mọi người" bỏ bộ lọc người dùng.
- Mỗi ngày nhóm theo người kèm giờ của từng người; trên 3 người thì thu gọn sẵn. Mốc 8h tính cho từng người, ngày chỉ xanh khi mọi người đủ 8h.
- Bộ lọc không chỉ chọn người (dự án, status…) làm thiếu giờ trong ngày, nên app chỉ hiện giờ và không so với 8h.
- "Tự động Done / Resolved" ở chế độ nhiều người chỉ đổi issue mà người đăng nhập có time log.
- Tên người được giao đứng trước mã issue trong Calendar và tab Dự án; tab Công việc đã có cột riêng.
- Tab Công việc và Calendar dùng chung `FilterFields`.

## Bằng chứng (API và Redmine giả lập)

| Kiểm tra | Kết quả |
| --- | --- |
| npx playwright test, Chrome | 78/78 PASS, có 11 test mới |
| team và auth trên WebKit | 17/17 PASS |
| npm run check:worker; npm run test:worker:runtime, Node 22 | 19/19 PASS; runtime smoke PASS |
| npm run check:deploy | 16/16 PASS |
| cargo test --workspace; check:rust; check:contracts | 43/43 PASS; PASS; khớp |

## Giới hạn và bước tiếp theo

- Chưa đối chiếu với Redmine thật. Chưa chạy app desktop, chưa deploy.
- Chỉ thấy time log mà quyền của tài khoản cho phép.
- Khi không chọn đích danh, số người là số người có time log trong tháng; người chưa log gì không được tính vào mục tiêu.
- Cần review độc lập trước khi chuyển DONE.
