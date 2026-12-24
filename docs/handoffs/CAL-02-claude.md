# CAL-02 — Bàn giao Claude Code

Thời gian UTC: 2026-12-24
Branch/worktree/base/head: task/CAL-02-weekday-rows / .worktrees/calendar-rows / 3e0c80a / b09eff1
Reviewer: chưa có

## Kết quả

- "Đã đóng" là status tên Closed, Done hoặc Resolved, vì contract chưa có `is_closed`. Rejected không được tính.
- Mỗi issue đếm một lần trong ngày dù có nhiều time log. Số đếm không đổi khi lọc, giống tổng giờ.
- Khi còn issue chưa tải được, số đã đóng hiện "–" thay vì đếm thiếu.
- Kiểu hiển thị được nhớ trên thiết bị (localStorage `estuary.calendarLayout.v1`).
- Ở kiểu dọc, lịch tự cuộn ngang tới tuần hiện tại sau khi tải. Tên thứ và đầu ngày giữ nguyên vị trí khi cuộn ngang.
- Progress ở kiểu dọc tô như cục pin; kiểu ngang là mực nước.
- Trace nối time log theo thứ tự Redmine trả về; Redmine không lưu giờ bắt đầu nên vị trí thanh không phải giờ thực tế. Mọi ngày dùng chung thang giờ (tối thiểu 8h, dài hơn nếu có ngày vượt 8h).
- Hiệu ứng nước tắt khi hệ thống bật giảm chuyển động.

## Bằng chứng (API giả lập)

| Kiểm tra | Kết quả |
| --- | --- |
| npx playwright test, Chrome | 53/53 PASS |
| npm run typecheck; prettier --check | PASS |
| Ảnh chụp 1440px cả hai kiểu, ngày có 10 issue | Thẻ không chồng nhau |

## Giới hạn và bước tiếp theo

- Chưa thử với Redmine thật, app desktop hoặc Safari/WebKit.
- Cần review độc lập trước khi chuyển DONE.
