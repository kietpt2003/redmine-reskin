# CAL-01 — Calendar và cập nhật theo workflow

Ngày: 2026-12-23. Owner: Codex, phạm vi được chủ dự án xác nhận qua hội thoại.

Calendar dùng time entries của tài khoản đã xác minh `/my/account`, tương tự tab Calendar của `my-only-tool`. Đây là lịch time log, không phải lịch ngày bắt đầu/hạn của toàn bộ issue chưa log time. Tổng giờ là toàn bộ time log của tài khoản trong ngày; bộ lọc dự án/status/tìm kiếm chỉ giới hạn thẻ và tập issue cập nhật. Mục tiêu tháng = số ngày T2–T6 * 8, chưa trừ ngày lễ/nghỉ phép.

## Transport và contract

Các type trong `crates/redmine-core/src/calendar.rs` được sinh sang `packages/contracts/src/index.ts`. Web và desktop có cùng CalendarTransport:

| Web | Tauri | Kết quả |
| --- | --- | --- |
| GET /api/calendar?month=YYYY-MM | calendar_month | CalendarMonth |
| GET /api/issues/:id | calendar_issue | Issue |
| GET /api/issues/:id/editor | calendar_issue_editor | IssueEditor |
| PATCH /api/issues/:id | calendar_update_issue | IssueSave |
| POST /api/issues/:id/complete | calendar_complete_issue | CompletionResult |

Session cookie upstream giữ ở Rust. GET `/time_entries.json` có user_id numeric từ profile, from/to, limit/offset; tăng offset theo số record thực tế thay vì giả định server chấp nhận limit=100. Xác minh response offset, chặn phân trang rỗng chưa đủ, lọc lại user và khoảng ngày, khử trùng entry ID. Chi tiết issue tải giới hạn bốn worker; đổi tháng loại bỏ kết quả cũ, lỗi chi tiết không làm mất time log.

### Xác thực JSON (sửa ngày 2026-12-23)

Redmine không nhận cookie phiên cho route `.json`; máy chủ công ty trả 401 `Basic realm="Redmine API"`. Rust dùng phiên cookie đọc API key của chính tài khoản tại `/my/api_key`, giữ trong RAM cùng session và gửi qua header `X-Redmine-API-Key`. Key không trả về UI, không ghi log/đĩa. Redmine có thể tự tạo key nếu tài khoản chưa có. Khi JSON trả 401, đọc lại key và thử lại GET đúng một lần; vẫn 401 thì báo PERMISSION_DENIED, không báo hết phiên. Form sửa issue và thao tác ghi vẫn dùng cookie + CSRF.

## Sửa issue

GET `/issues/:id/edit` lấy form thật, CSRF, lock_version và các trường cho phép. Contract không chứa CSRF. UI hỗ trợ subject, description, status, progress, assignee, priority, dates, estimated_hours, notes, category/version và custom text/select/textarea/multiple được render và cho sửa. Không cho đổi project/tracker/parent vì những thay đổi đó cần thêm luồng refresh schema; không upload attachment/log time trong CAL-01.

PATCH nhận `{lockVersion, changes:[{key,values}]}`. Rust tải lại form, kiểm tra lock, allowlist, quyền từng field, options, required và progress 0–100; gửi duy nhất thay đổi + lock + CSRF bằng HTML POST `_method=put` cùng origin, cookie. Redmine tiếp tục validation workflow/quyền. Không retry mutation. HTTP 409 => CONFLICT, 422 hoặc form lỗi HTTP 200 => VALIDATION_FAILED; không xóa phiên vì lỗi nghiệp vụ. Sau redirect lưu thành công, tải lại JSON; lỗi đọc sau lưu trả `refreshRequired=true` để tránh báo lưu thất bại và mời ghi lại notes.

## Log time từ thẻ issue

| Web | Tauri | Kết quả |
| --- | --- | --- |
| GET /api/issues/:id/time-log | calendar_time_log_form | TimeLogForm |
| POST /api/issues/:id/time-log | calendar_log_time | TimeLogSave |

GET `/issues/:id/time_entries/new` (cookie) lấy hoạt động theo dự án và kiểm tra quyền. POST `/time_entries.json` (API key) để ghi. Chỉ thử lại đúng một lần khi 401, vì khi đó Redmine chưa ghi gì; timeout/5xx không gửi lại, UI khóa nút và yêu cầu tải lại lịch. 201 nhưng không đọc được nội dung trả `entry=null`, UI tải lại tháng. Chưa hỗ trợ custom field của time entry: nếu bắt buộc, UI hiện lỗi 422 từ Redmine.

Desktop mở issue qua `open_issue(id)`; Rust tự ghép URL Redmine cố định, UI không truyền URL.

## Tự động Done/Resolved

Thao tác được người dùng bấm cho tập issue đã lọc hiện tại, không tự chạy khi mở Calendar. UI chụp tập ID duy nhất và chạy tuần tự, khóa điều hướng/bộ lọc/sửa trong khi chạy. Backend đọc chi tiết mới nhất, bỏ qua Done/Resolved +100%. Nếu status chưa đúng, chọn option tên Done, sau đó Resolved từ workflow của issue; không dùng ID cố định và không tự chuyển Closed. Nếu progress chưa 100%, chỉ gửi thêm done_ratio. Workflow không hỗ trợ báo lỗi riêng, tiếp tục issue khác. Kết quả server không xác nhận mục tiêu hoặc không đọc được sau lưu => warning. Hết phiên dừng hàng đợi. Closed gạch ngang tên issue; Bug có màu đỏ, tracker/status dùng màu ổn định.

## Nguồn tham khảo

- Source local: `my-only-tool/src/features/redmine/components/RedmineCalendarTab.tsx`, `calendarIssues.ts`; `ConvertLocaleKeyToExcel/src/controllers/redmine.controller.ts` và `issue.controller.ts` (chỉ đọc).
- [Redmine Time Entries](https://www.redmine.org/projects/redmine/wiki/Rest_TimeEntries): lọc user/date và pagination.
- [Redmine Issues](https://www.redmine.org/projects/redmine/wiki/Rest_Issues): chi tiết issue; danh sách mặc định chỉ issue mở nên CAL-01 đọc chi tiết từng ID, bao gồm issue đóng có time log.

## Giới hạn kiểm chứng

Chưa kiểm chứng bằng tài khoản công ty hoặc ghi live. REST cookie session và HTML editor được test bằng fixture; plugin/theme/phiên bản Redmine thực tế có thể cần bổ sung parser khi cung cấp môi trường test. Native commands compile trên macOS; Chrome kiểm chứng native dispatch giả lập, chưa smoke app đóng gói hoặc Windows.
