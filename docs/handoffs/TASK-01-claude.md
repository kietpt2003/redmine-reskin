# TASK-01 — Bàn giao Claude Code

Thời gian UTC: 2026-12-24
Branch/base/head: task/TASK-01-issue-list / 3e697f8 / xem nhánh
Reviewer: chưa có

## Kết quả

- "Liên quan đến tôi" là được giao cho tôi, tôi tạo hoặc tôi theo dõi. Redmine chỉ ghép bộ lọc bằng AND nên app đọc lần lượt từng mục rồi gộp, bỏ trùng và sắp xếp lại. Mặc định thêm status đang mở; mọi điều kiện đều bỏ được.
- Danh sách bộ lọc, nhóm, thứ tự và điều kiện đọc từ trang `/issues` của Redmine nên theo đúng quyền tài khoản. Lựa chọn tải riêng lấy từ `/queries/filter`.
- Một bộ lọc danh sách chọn được nhiều giá trị. Sửa issue và log time dùng lại hộp thoại của Calendar.
- Redmine trả 422 cho `*.json` thì app hiện đúng lý do của Redmine.

## Bằng chứng (API và Redmine giả lập)

| Kiểm tra | Kết quả |
| --- | --- |
| npx playwright test, Chrome | 67/67 PASS, có 13 test mới |
| Cùng test của tab trên WebKit 27.2; cuộn trackpad và chuột mô phỏng trong WKWebView macOS | 13/13 PASS; cuộn tiếp được khi trang sau đang tải |
| npm run check:worker; npm run test:worker:runtime, Node 22 | 18/18 PASS; runtime smoke PASS |
| npm run check:deploy | 16/16 PASS |
| cargo test --workspace; check:rust; check:contracts | 40/40 PASS; PASS; khớp |

## Giới hạn và bước tiếp theo

- Chưa đối chiếu với Redmine thật. Chưa chạy app desktop, chưa deploy.
- Bộ lọc chỉ có trong từng dự án (như Category hoặc custom field riêng của dự án) không nằm ở trang Issues chung nên chưa có.
- Chủ dự án báo app macOS bị kẹt khi cuộn bằng chuột (máy có Mos 3.5.0). Chưa tái hiện được đúng lỗi này; đã sửa các nguyên nhân tìm thấy: đọc lại từ đầu ở mỗi trang, chỉ tải khi sát đáy, vùng cuộn riêng trong bảng. Chủ dự án đã xác nhận hết kẹt trên bản build mới.
- Cần review độc lập trước khi chuyển DONE.
