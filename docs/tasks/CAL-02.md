# CAL-02 — Nâng cấp Calendar: hai kiểu hiển thị, số task đã đóng, mực nước Progress

Nâng cấp tính năng Calendar đã có của [CAL-01](CAL-01.md); giữ nguyên API, bộ lọc, log time, sửa issue và cập nhật hàng loạt.

Owner/session: Claude Code, chủ dự án giao trực tiếp qua hội thoại.
Reviewer: chưa có.
Branch/worktree/base commit: task/CAL-02-weekday-rows / .worktrees/calendar-rows / 3e0c80a.
Trạng thái: REVIEW. Coordinator bổ sung vào PROJECT-CHECKLIST.md khi tích hợp.

## Kết quả cần đạt

- Dropdown "Kiểu hiển thị": Thứ nằm ngang (mặc định, như CAL-01) hoặc Thứ nằm dọc.
- Kiểu dọc: thứ nằm bên trái, mỗi tuần một cột, mỗi ngày là một trace: mỗi time log một thanh dài theo số giờ, nối tiếp nhau; bấm vào thanh mở thẻ issue.
- Thanh bên dùng màu và nền nước động của màn hình đăng nhập; tab đang chọn màu 64D6F0. Nền trang và viền theo tông xanh nhạt.
- Đầu mỗi ngày hiển thị số task đã đóng / tổng số task.
- Progress: kiểu ngang là mực nước dâng trong thẻ; kiểu dọc là phần tô từ trái sang phải như cục pin. Đầy ở 100%, màu xanh lá của pin.

## Phạm vi

`apps/web/src/calendar/`, `apps/web/src/{styles.css,projects/projects.css,report/report.css}`, `apps/web/src/i18n/`, `tests/browser/calendar.spec.ts`. Không đổi API hay contract. Xem [bàn giao](../handoffs/CAL-02-claude.md).
