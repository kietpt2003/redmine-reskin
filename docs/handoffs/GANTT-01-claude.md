# GANTT-01 — Bàn giao Claude Code

Thời gian UTC: 2026-12-24
Branch/base/head: task/GANTT-01-progress / 006834e / xem nhánh
Reviewer: chưa có

## Kết quả

- Mỗi issue là một thanh từ start date đến due date, phần tô là Progress. Quá hạn tô đỏ, đã xong tô xanh, chỉ có một ngày thì viền nét đứt, không có ngày nào thì vào nhóm "Chưa có ngày".
- Mặc định là issue đang mở liên quan đến tôi. Chọn một dự án thì đọc cả dự án con, issue của mọi người và issue đã đóng, vì thiếu issue đã đóng thì tiến độ sẽ thấp hơn thực tế.
- Tiến độ là trung bình Progress của các issue có đủ hai ngày, issue đã đóng tính 100%. Kế hoạch là mức cần đạt hôm nay nếu làm đều từ ngày bắt đầu đến hạn. Cả hai không tính theo estimated time.
- Biểu đồ luôn vừa chiều rộng màn hình (4 tuần, 3 tháng, 12 tháng) và chuyển khoảng bằng nút, nên không có vùng cuộn ngang.
- Chấm dưới thanh là ngày có log time của bất kỳ ai, đọc theo tháng bằng `POST /api/team` với bộ lọc dự án. Chế độ 12 tháng không đọc time log.
- `TaskFilters` tách từ tab Công việc để dùng chung.

## Bằng chứng (API giả lập)

| Kiểm tra | Kết quả |
| --- | --- |
| npx playwright test, Chrome | 88/88 PASS, có 10 test mới |
| gantt và tasks trên WebKit | 23/23 PASS |
| npm run test:worker:runtime; npm run check:deploy | PASS; 16/16 PASS |

## Giới hạn và bước tiếp theo

- Chưa đối chiếu với Redmine thật. Chưa chạy app desktop, chưa deploy.
- Mỗi lượt đọc khoảng 500 issue; dự án lớn hơn hiện nút tải tiếp và báo tiến độ chưa đầy đủ.
- Chưa có biểu đồ tiến độ theo từng ngày (burndown): Redmine chỉ trả Progress hiện tại, phải đọc lịch sử từng issue.
- Cần review độc lập trước khi chuyển DONE.
