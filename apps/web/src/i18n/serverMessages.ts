/**
 * English for the fixed Vietnamese texts of the Rust client, gateway and Workers, plus the errors
 * created in the UI. Anything else (such as validation text written by Redmine) is shown as is.
 * tests/deployment/i18n.test.mjs fails when a server text is missing here.
 */
export const serverMessages: Record<string, string> = {
  // Created in the UI
  'Chưa kết nối được ứng dụng. Vui lòng kiểm tra mạng và thử lại.':
    'Could not reach the application. Check your network and try again.',
  'Dữ liệu không đúng tháng đã chọn.': 'The data does not match the selected month.',
  'Không nhận được xác nhận từ Redmine. Time log có thể đã được ghi; hãy tải lại lịch để kiểm tra trước khi log lại.':
    'Redmine did not confirm. The time may already be logged; reload the calendar and check before logging again.',
  'Không nhận được xác nhận từ Redmine. Subtask có thể đã được tạo; hãy đồng bộ để kiểm tra trước khi tạo lại.':
    'Redmine did not confirm. The subtask may already exist; sync and check before creating it again.',

  // Sessions and connection
  'Dữ liệu nhập không hợp lệ.': 'The input is not valid.',
  'Vui lòng nhập tên đăng nhập và mật khẩu hợp lệ.': 'Enter a valid username and password.',
  'Tên đăng nhập hoặc mật khẩu Redmine không đúng.': 'Incorrect Redmine username or password.',
  'Phiên Redmine đã hết hạn. Vui lòng đăng nhập lại.':
    'Your Redmine session has expired. Please sign in again.',
  'Tài khoản không có quyền truy cập nội dung này.':
    'Your account does not have access to this content.',
  'Tài khoản yêu cầu xác thực hai bước. Vui lòng dùng Redmine gốc.':
    'This account requires two-factor authentication. Please use the original Redmine.',
  'Tài khoản yêu cầu xác thực hai bước. Bản cơ bản chưa hỗ trợ bước này; vui lòng dùng Redmine gốc.':
    'This account requires two-factor authentication, which is not supported yet. Please use the original Redmine.',
  'Chưa kết nối được Redmine. Vui lòng thử lại.': 'Could not reach Redmine. Please try again.',
  'Chưa kết nối được Redmine. Vui lòng kiểm tra mạng và thử lại.':
    'Could not reach Redmine. Check your network and try again.',
  'Phản hồi Redmine chưa được hỗ trợ. Vui lòng mở Redmine gốc.':
    'This Redmine response is not supported. Please open the original Redmine.',
  'Phản hồi Redmine chưa được hỗ trợ. Vui lòng thử lại hoặc mở Redmine gốc.':
    'This Redmine response is not supported. Try again or open the original Redmine.',
  'Có quá nhiều yêu cầu đăng nhập. Vui lòng chờ một phút.':
    'Too many sign-in attempts. Please wait a minute.',
  'Có quá nhiều yêu cầu đăng nhập. Vui lòng chờ một phút rồi thử lại.':
    'Too many sign-in attempts. Wait a minute and try again.',
  'Nguồn truy cập không hợp lệ. Vui lòng mở đúng địa chỉ ứng dụng.':
    'Invalid origin. Please open the application at its correct address.',
  'Nguồn truy cập không hợp lệ. Vui lòng mở lại ứng dụng từ địa chỉ đã cấu hình.':
    'Invalid origin. Please reopen the application from its configured address.',
  'Redmine chưa cho tài khoản này dùng REST API. Mở Redmine gốc, vào Tài khoản của tôi để kiểm tra API access key.':
    'Redmine does not allow this account to use the REST API. Open the original Redmine and check the API access key under My account.',
  'Dữ liệu phản hồi vượt giới hạn cho phép.': 'The response is larger than the allowed limit.',
  'API không tồn tại.': 'This API does not exist.',
  'Phương thức không được hỗ trợ.': 'This method is not supported.',

  // Deployment
  'Chưa cấu hình PUBLIC_ORIGIN cho backend Worker.':
    'PUBLIC_ORIGIN is not configured for the backend Worker.',
  'Chưa kết nối được backend Cloudflare Worker. Kiểm tra service binding REDMINE_BACKEND.':
    'Could not reach the Cloudflare Worker backend. Check the REDMINE_BACKEND service binding.',
  'Chưa cấu hình đúng PUBLIC_ORIGIN/GATEWAY_ORIGIN cho Pages.':
    'PUBLIC_ORIGIN/GATEWAY_ORIGIN are not configured correctly for Pages.',
  'Gateway trả về redirect không được hỗ trợ.': 'The gateway returned an unsupported redirect.',
  'Chưa kết nối được API qua Cloudflare Tunnel. Kiểm tra gateway và tunnel.':
    'Could not reach the API through Cloudflare Tunnel. Check the gateway and the tunnel.',
  'Không kết nối được gateway. Kiểm tra máy chạy server và Cloudflare Tunnel.':
    'Could not reach the gateway. Check the server machine and Cloudflare Tunnel.',

  // Issues
  'Mã issue không hợp lệ.': 'Invalid issue ID.',
  'Mã issue/dự án không hợp lệ.': 'Invalid issue or project ID.',
  'Không lưu được issue. Kiểm tra các trường bắt buộc và workflow.':
    'Could not save the issue. Check the required fields and the workflow.',
  'Không lưu được dữ liệu. Kiểm tra các trường bắt buộc và workflow.':
    'Could not save the data. Check the required fields and the workflow.',
  'Issue đã được người khác thay đổi. Mở lại để tải dữ liệu mới nhất.':
    'Someone else changed this issue. Reopen it to load the latest data.',
  'Bạn không có quyền sửa issue này.': 'You do not have permission to edit this issue.',
  'Chọn từ 1 đến 100 trường để cập nhật issue.':
    'Select between 1 and 100 fields to update the issue.',
  'Trường cần cập nhật không được phép sửa trong workflow hiện tại.':
    'The current workflow does not allow editing this field.',
  'Trường không được phép sửa trong workflow hiện tại.':
    'The current workflow does not allow editing this field.',
  'Giá trị trường issue không hợp lệ hoặc vượt giới hạn.':
    'The issue field value is invalid or exceeds the limit.',
  'Giá trị không thuộc các lựa chọn được workflow cho phép.':
    'The workflow does not allow this value.',
  'Giá trị không thuộc lựa chọn workflow cho phép.': 'The workflow does not allow this value.',
  'Workflow của issue không cho phép chuyển sang Done/Resolved.':
    'The issue workflow does not allow changing to Done/Resolved.',
  'Đã gửi cập nhật nhưng trạng thái/progress trả về chưa là Done/Resolved và 100%.':
    'The update was sent, but the returned status/progress is not Done/Resolved and 100%.',
  'Đã lưu nhưng status/progress trả về chưa là Done/Resolved và 100%.':
    'Saved, but the returned status/progress is not Done/Resolved and 100%.',
  'Đã lưu nhưng chưa tải lại được issue. Tải lại để xác minh trước khi thao tác tiếp.':
    'Saved, but the issue could not be reloaded. Reload to verify before continuing.',
  'Đã lưu nhưng chưa tải lại được issue; tải lại để xác minh trước khi thao tác tiếp.':
    'Saved, but the issue could not be reloaded. Reload to verify before continuing.',
  'Bạn không có quyền tạo issue trong dự án này.':
    'You do not have permission to create issues in this project.',
  'Tracker này không dùng được trong dự án.': 'This tracker is not available in the project.',
  'Tracker này không cho phép đặt issue cha. Hãy chọn tracker khác.':
    'This tracker does not allow a parent issue. Choose another tracker.',
  'Vui lòng điền đủ các trường bắt buộc.': 'Please fill in all required fields.',

  // Field labels used when the Redmine form has none
  'Tiêu đề': 'Subject',
  'Mô tả': 'Description',
  'Người phụ trách': 'Assignee',
  'Ưu tiên': 'Priority',
  'Ngày bắt đầu': 'Start date',
  'Hạn hoàn thành': 'Due date',
  'Giờ dự kiến': 'Estimated hours',
  'Ghi chú': 'Notes',
  'Danh mục': 'Category',
  'Phiên bản': 'Target version',
  'Trường tùy chỉnh': 'Custom field',

  // Time logs
  'Tháng có quá nhiều time log; không thể tải đủ dữ liệu.':
    'This month has too many time logs to load completely.',
  'Tháng phải có định dạng YYYY-MM.': 'The month must use the YYYY-MM format.',
  'Tháng phải có định dạng YYYY-MM (1900–9999).':
    'The month must use the YYYY-MM format (1900–9999).',
  'Bạn không có quyền log time cho issue này, hoặc dự án chưa bật Time tracking.':
    'You do not have permission to log time on this issue, or the project has Time tracking disabled.',
  'Redmine không chấp nhận time log này.': 'Redmine did not accept this time log.',
  'Dự án chưa có hoạt động nào để log time.': 'The project has no activities for time logging.',
  'Ngày log time không hợp lệ.': 'Invalid time log date.',
  'Số giờ phải lớn hơn 0 và không quá 24.': 'Hours must be more than 0 and at most 24.',
  'Vui lòng chọn hoạt động.': 'Please choose an activity.',
  'Ghi chú tối đa 1024 ký tự.': 'The comment can have at most 1024 characters.',
  'Ngày, số giờ hoặc ghi chú log time không hợp lệ.':
    'The time log date, hours or comment is not valid.',

  // Spent time report
  'Tùy chọn báo cáo không hợp lệ.': 'The report options are not valid.',
  'Vui lòng điền đủ giá trị cho các bộ lọc.': 'Please fill in every filter value.',
  'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.':
    'The start date must be on or before the end date.',

  // Tasks
  'Bộ lọc không hợp lệ.': 'The filters are not valid.',
  'Bộ lọc lịch không hợp lệ.': 'The calendar filters are not valid.',
  'Bộ lọc công việc không hợp lệ.': 'The task filters are not valid.',

  // Projects
  'Danh sách dự án không hợp lệ.': 'Invalid project list.',
  'Danh sách dự án không hợp lệ hoặc vượt quá 500 dự án.':
    'The project list is invalid or has more than 500 projects.',
  'Ngày lọc không hợp lệ.': 'Invalid filter date.',
  'Dữ liệu quá lớn, hãy thu hẹp bộ lọc.': 'Too much data. Narrow the filters.',
  'Redmine phản hồi quá lâu. Hãy thu hẹp bộ lọc (Created: Last 2 Months, Only Favorite Projects) rồi thử lại.':
    'Redmine took too long to respond. Narrow the filters (Created: Last 2 Months, Only Favorite Projects) and try again.',
  'Redmine cần quá nhiều thời gian/yêu cầu. Hãy thu hẹp bộ lọc dự án hoặc ngày tạo rồi thử lại.':
    'Redmine needs too much time or too many requests. Narrow the project or creation date filter and try again.',
};
