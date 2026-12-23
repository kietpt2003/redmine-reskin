# CAL-01 — Bàn giao Codex / Calendar

Thời gian UTC: 2026-12-23T13:52:20+00:00.
Branch/worktree/base: task/CAL-01-calendar / /private/tmp/redmine-reskin-cal-01 / f5e4b97.
Branch nhận để chạy/review: feature/Weekly_Calendar tại /Volumes/KINGSTON/SOURCE/redmine-reskin; các thay đổi bàn giao chưa commit. Không push/phát hành.
Reviewer: chưa có reviewer độc lập; trạng thái REVIEW, chưa DONE.

## Kết quả và file

Calendar mới ở `apps/web/src/calendar/`: time log cá nhân theo tháng, lọc dự án/status/giờ/tìm kiếm, Status/Progress trên thẻ, sửa issue theo form workflow thật, thông tin phụ trách/ưu tiên/ngày, màu đủ/chưa đủ 8h; Bug đỏ và Closed gạch ngang. Tổng giờ vẫn bao gồm time log không gắn issue. Bộ lọc chỉ giới hạn thẻ và tập issue cho bulk; tổng ngày luôn là toàn bộ time log cá nhân.

Bulk chụp ID duy nhất đang hiển thị, chạy tuần tự và chỉ sửa field chưa đúng thành Done (ưu tiên) hoặc Resolved và progress100%; không tự chạy khi mở trang. Hàng đợi hiển thị trạng thái/tiến độ/lỗi, khóa tháng/filter/edit/navigation, tiếp tục sau lỗi riêng; hết phiên dừng phần còn lại. Đọc mới trước ghi, kiểm tra lock, lấy ID status từ options thật, cảnh báo khi server không xác nhận kết quả.

`crates/redmine-core/src/calendar.rs` + exporter/TS contract, `crates/redmine-client/src/calendar.rs`, gateway routes và native commands dùng chung xử lý. Cookie/CSRF upstream chỉ ở Rust, không trả về JS. Mutation HTML POST `_method=put` có CSRF/origin/lock. 403/409/422 nghiệp vụ giữ phiên; đọc thất bại sau lưu được phân biệt với lỗi lưu. Source `my-only-tool`/backend cũ chỉ đọc, không thay đổi.

`tests/browser/calendar.spec.ts`, Rust calendar fixture tests và gateway security/session tests bổ sung; Playwright cho chọn PLAYWRIGHT_PORT để không tranh port với dev của người dùng. Cargo chỉ thêm dependency serde/serde_json đã tồn tại trong workspace.

Chi tiết API/phạm vi parser: [CAL-01](../decisions/CAL-01.md). Không thay đổi cơ chế login hoặc dùng credential từ repo tham khảo.

## Bằng chứng

| Kiểm tra | Lệnh / môi trường | Kết quả |
| --- | --- | --- |
| Chrome mock | PLAYWRIGHT_PORT=5193 npm test, Google Chrome | 15/15 PASS; 7 Calendar + 8 auth regression, có mobile và native-dispatch mock |
| Rust fixtures | cargo test -p redmine-client -p web-gateway | 20/20 PASS (10 client + 10 gateway), gồm 6 Calendar fixtures và 2 gateway guard tests |
| Compile/static | npm run build:web, npm run typecheck | PASS |
| Native/static | cargo clippy --workspace --all-targets -- -D warnings | PASS trên macOS arm64, bao gồm native commands; không phải runtime smoke |
| Contract/style | npm run check:contracts, npm run check:format | PASS |
| Docs | npm run check:docs | PASS: 12 docs, local links/procedures/dependencies |

Kiểm tra tích hợp đã chạy lại tại workspace nhận `feature/Weekly_Calendar`: web build/typecheck, contract drift, docs validator, 20 Rust tests và 15 Chrome tests đều PASS. Các file đích được đối chiếu base trước khi đưa thay đổi về và đối chiếu SHA-256 với worktree sau kiểm tra.

## Giới hạn và bước tiếp theo

Chưa dùng tài khoản thật để xác minh REST cookie session, form HTML production hoặc ghi issue; không tạo/sửa dữ liệu production trong quá trình test. Chỉ có fixture + Chrome mock, chưa smoke app desktop đóng gói/Windows. Reviewer kiểm tra workflow thực tế, status labels Done/Resolved, parent issue progress tự tính, required custom fields/plugin form và quyền đọc/sửa bằng tài khoản test trước nghiệm thu live.

Đây là lịch time log như tool cũ, chưa hiển thị issue chưa log time, chưa thêm thao tác tạo time log/upload. Parser hỗ trợ trường text/date/number/url/email/select/textarea/multiple thật sự được quyền sửa; checkbox/radio và đổi project/tracker/parent cần luồng tiếp theo. Không tự suy đoán status khác Done/Resolved. Mục tiêu tháng chưa trừ ngày lễ/nghỉ phép. Nếu Done % không được workflow cho sửa, báo lỗi riêng và không gửi thay đổi một phần.

Chạy lại npm run dev ở workspace nhận sau bàn giao để gateway nạp routes mới; tải lại trang rồi vào Calendar. Không tự dừng dev server hiện tại hoặc làm mất phiên đang dùng trong task này.

## Bổ sung hướng dẫn sử dụng

Theo yêu cầu tiếp theo của chủ dự án, thêm `docs/HUONG-DAN-SU-DUNG.md` và liên kết từ README. File bao gồm chuẩn bị môi trường, chạy server/web chung hoặc riêng, origin/port, desktop dev/debug, build app/DMG debug, chạy UI đã build/preview, Calendar, xử lý lỗi và ví dụ PowerShell. Đối chiếu package scripts, dev launcher, gateway main, Tauri config và CLI help tại workspace hiện tại.

Kiểm chứng docs-only: 14 npm script được tham chiếu đều tồn tại; 34 khối shell parse bằng `zsh -n`; `npm run check:docs` và `git diff --check` PASS. Không chạy lại desktop/build installer hoặc thay đổi tiến trình đang chạy; Windows chỉ có hướng dẫn cấu hình, chưa runtime smoke.
