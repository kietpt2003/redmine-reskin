# CAL-01 — Calendar theo time log và cập nhật issue

Owner/session: Codex / phiên Calendar 2026-12-23; chủ dự án xác nhận task và bảng điều phối qua hội thoại.
Reviewer: chưa có reviewer độc lập; giữ trạng thái REVIEW sau kiểm chứng.
Branch/worktree/base: task/CAL-01-calendar / /private/tmp/redmine-reskin-cal-01 / f5e4b97.

## Kết quả cần đạt

Thêm Calendar từ nền tảng đăng nhập hiện có, tham khảo `my-only-tool` chỉ đọc. Time log của chính tài khoản, phân trang đầy đủ theo tháng; Status/Progress hiển thị ngay sau tải chi tiết, sửa issue từ thẻ. Tổng giờ mỗi ngày xanh khi >=8h, hồng khi đã log nhưng thiếu 8h hoặc ngày làm việc đã đến hạn chưa log. Ngày tương lai/cuối tuần chưa log có màu trung tính.

Lọc tháng, dự án, status, số giờ và tìm ID/tên/ghi chú. Nút Done/Resolved + Progress 100% chỉ xử lý issue duy nhất đang hiển thị, đọc lại trước khi ghi, bỏ qua issue đã hoàn tất, chỉ ghi trường chưa đúng. Hàng đợi hiển thị trạng thái từng issue và phần trăm; lỗi riêng không dừng toàn bộ, hết phiên dừng thao tác còn lại.

## Phạm vi được cấp

`apps/web/src/`, `apps/desktop/src-tauri/src/lib.rs`, `crates/`, `packages/contracts/`, `tests/browser/`, `playwright.config.ts`, Cargo manifest/lock khi cần; tài liệu task, decision, handoff, kiến trúc/README và checklist qua phạm vi chủ dự án đã xác nhận. Không sửa repo tham khảo.

## Phụ thuộc và hợp đồng

AUTH-01, DATA-01, UI-01, WRITE-01, TIME-01 (thực hiện phần Calendar). Hợp đồng Rust sinh TypeScript; gateway và Tauri dùng chung RedmineSession. Xem [quyết định](../decisions/CAL-01.md).

## Kiểm chứng

Fixture Rust: phân trang thực tế, giới hạn user/tháng, workflow/status ID, lock version, validation, quyền, CSRF/cookie, không ghi thừa, lỗi reload sau lưu.
Chrome mock: filter, stale month response, status/progress ban đầu, edit/conflict, deduplicate và scope bulk, queue, mobile, native dispatch và hồi quy login. Build/typecheck/fmt/clippy/contract drift/docs.
Không thử ghi dữ liệu production. Live login/read/write cần tài khoản và môi trường test được cấp.

## Bàn giao

[CAL-01-codex.md](../handoffs/CAL-01-codex.md).
