# PROJ-03 — Tab Dự án nhanh, tải ít cho máy chủ Redmine

Owner/session: Claude Code, chủ dự án giao trực tiếp qua hội thoại ngày 2026-12-30.
Reviewer: chưa chỉ định.
Branch/worktree/base: task/PROJ-02-month-slider / workspace gốc / 371472e, làm tiếp trên thay đổi PROJ-02 chưa commit.
Trạng thái và heartbeat: xem PROJECT-CHECKLIST.md.

## Kết quả cần đạt

- Giữ tab Dự án hiện có. Slider tháng hiện giá trị đang chọn ngay trên nút kéo; kéo nhiều nấc chỉ quét một lần sau khi dừng.
- Thêm tab Dự án nhanh: không quét toàn bộ issue, mỗi thao tác đọc tối đa một trang nhỏ của một dự án.

## Phạm vi được cấp

apps/web/src/, apps/worker/src/, apps/desktop/src-tauri/, crates/, packages/contracts/, tests/browser/, tests/worker/, tài liệu PROJ-03 và dòng điều phối.

## Phụ thuộc và hợp đồng

Phụ thuộc PROJ-02. Hợp đồng: [quyết định PROJ-03](../decisions/PROJ-03.md).

## Bàn giao

[PROJ-03-claude](../handoffs/PROJ-03-claude.md).
