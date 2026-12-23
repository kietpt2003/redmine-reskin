# CAL-01 — Bàn giao Claude Code / sửa lỗi Calendar

Thời gian UTC: 2026-12-23T14:16:22Z
Branch/worktree/base/head: feature/Weekly_Calendar / workspace gốc / f5e4b97 / chưa commit.
Reviewer: chưa có. Sửa theo yêu cầu trực tiếp của chủ dự án trên bản bàn giao CAL-01 chưa commit; worktree /private/tmp/redmine-reskin-cal-01 chưa có các sửa đổi này. Chưa cập nhật bảng điều phối, chờ coordinator.

## Kết quả và file

- Web 401: `crates/redmine-client/src/lib.rs`, `calendar.rs` dùng API key cho JSON, xem [quyết định CAL-01](../decisions/CAL-01.md). Fixture nay từ chối JSON không có key.
- `crates/redmine-core/src/calendar.rs`: nhận `comments: null`.
- Desktop bị Tauri chặn lệnh: khai báo 5 lệnh Calendar trong `build.rs`, `permissions/calendar.toml`, `capabilities/main.json`; có test đối chiếu.
- Giao diện: thay `input type=month` bằng hai select tháng/năm, vừa đủ 7 cột ở cửa sổ 1180px, sidebar cố định, không hiện số 0 khi tải lỗi.

- Log time ngay trên thẻ (`apps/web/src/calendar/TimeLogDialog.tsx`) và mở link issue từ desktop bằng trình duyệt mặc định; hợp đồng xem quyết định CAL-01.

## Bằng chứng

| Kiểm tra | Lệnh / môi trường / artifact | Kết quả |
| --- | --- | --- |
| Rust fixtures | cargo test --locked | 23/23 PASS |
| Native/static | cargo clippy --workspace --all-targets --locked -- -D warnings | PASS |
| Chrome mock | npm test, dùng server dev đang chạy | 19/19 PASS |
| Live, không đăng nhập | GET time_entries.json và my/api_key | 401 Basic; my/api_key chuyển về login |

## Giới hạn và bước tiếp theo

Chủ dự án xác nhận Calendar đã tải được sau khi khởi động lại gateway. Chưa ghi time log thật; chưa xác minh form hoạt động thực tế. Chưa chạy app desktop thật; giao diện mới xem trên Chrome, chưa xem trên WKWebView/Windows. ts-rs in cảnh báo bỏ qua `deserialize_with`, contract không đổi. Cần khởi động lại gateway/desktop để nạp route và lệnh mới.
