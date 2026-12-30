# PROJ-03 — Bàn giao Claude Code

Thời gian UTC: 2026-12-30T04:08:16Z
Branch/worktree/base/head: task/PROJ-02-month-slider / workspace gốc / 371472e / chưa commit, nằm chung với thay đổi PROJ-02.
Reviewer: chưa chỉ định.

## Kết quả và file

- Slider tháng tách thành MonthSlider.tsx, dùng ở cả hai tab; số tháng hiện ngay trên nút kéo.
- Tab Dự án cũ: kéo slider chỉ quét một lần sau khi dừng 350 ms. Chế độ dev không còn quét hai lượt khi mở tab.
- Tab Dự án nhanh: ProjectBoard.tsx, board.ts, board.css; endpoint ở Rust gateway, Worker và desktop.
- Hợp đồng mới ProjectTaskQuery; xem [quyết định PROJ-03](../decisions/PROJ-03.md).

## Bằng chứng

| Kiểm tra | Lệnh / môi trường | Kết quả |
| --- | --- | --- |
| Rust | npm run check:rust; npm run test:rust | PASS, 45 test |
| Contract | npm run check:contracts | PASS |
| Worker | npm run check:worker (Node 23.10) | PASS, 20 test |
| Deploy/i18n | npm run test:deploy | PASS, 16 test |
| Giao diện | Playwright Chrome, API mock, dùng server dev 5173 | PASS, 96 test |
| Static/build | typecheck, check:format, vite build | PASS |

Test đếm số request: mở tab 1 request dự án và 0 issue; mỗi trang 1 request; quay lại dự án đã xem 0 request.

## Giới hạn và bước tiếp theo

- Chưa đọc Redmine thật và chưa đo tải trên hạ tầng công ty. Các số trên là số request theo thiết kế, không phải thời gian phản hồi.
- Không có giới hạn chung cho nhiều người dùng cùng lúc.
- Chưa chạy app desktop; mới biên dịch và clippy.
- Tab Dự án cũ vẫn quét toàn bộ mỗi khi mở hoặc đổi bộ lọc.
- Cần khởi động lại gateway để có endpoint mới; Worker cần deploy trước hoặc cùng Pages.
