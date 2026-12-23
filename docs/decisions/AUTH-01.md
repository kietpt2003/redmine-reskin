# AUTH-01 — Nền tảng đăng nhập trực tiếp

Ngày: 2026-12-23. Scope theo yêu cầu mới: làm nền tảng và login trước. Coordinator bootstrap: Codex; một writer trong workspace hiện tại, không tạo remote/commit hoặc gọi agent khác.

## Quyết định

Giữ cơ chế GET login/CSRF → POST form/cookie của `my-only-tool` và backend tham khảo. Ứng dụng mới có Rust client riêng, không phụ thuộc JWT/Premium/database của công cụ cũ. Origin Redmine cố định phía Rust, không nhận URL tùy ý từ UI.

Xác minh `/my/account` sau login thay vì tin redirect 302 hoặc bắt buộc REST API. Profile trả về chỉ có ID, login, displayName; không trả API key/password/email/cookie. Dùng HTML parser, không regex để lấy CSRF và tài khoản.

Giai đoạn cơ bản giữ session trong RAM, không lưu mật khẩu hoặc credential ra đĩa. Web có opaque HttpOnly session cookie, origin check cho POST, TTL 8 giờ, rate limit login và giới hạn session. Desktop có state riêng cho mỗi app process và chỉ cho window local gọi auth commands. Chưa có nhu cầu ghi credential vào OS credential store/server secret store vì chưa triển khai nhớ đăng nhập qua lần khởi động.

Không port việc lưu password từ công cụ cũ. Khi upstream session hết hạn, yêu cầu đăng nhập lại. Không retry mutation; phiên bản này chưa có mutation nghiệp vụ. Đăng xuất bỏ cookie jar local, không tác động browser session khác.

## Hợp đồng đầu tiên

`packages/contracts/src/index.ts` được sinh từ models Rust bằng ts-rs.

| Luồng | Web | Desktop | Kết quả |
| --- | --- | --- | --- |
| Đọc phiên | GET `/api/auth/me` | `auth_status` | AuthStatus, profile null nếu chưa có phiên |
| Đăng nhập | POST `/api/auth/login` | `auth_login` | LoginInput → AuthStatus |
| Đăng xuất | POST `/api/auth/logout` | `auth_logout` | AuthStatus với profile null |
| Mở Redmine gốc | Link HTTPS cố định | `open_redmine` | Mở URL công ty bằng browser hệ thống |

ErrorCode phân biệt invalid credentials, hết phiên, permission, 2FA, lỗi upstream, phản hồi lạ, rate limit và origin. Khi không có phiên, status trả profile null; khi phiên upstream đang có đã hết hạn, status báo SESSION_EXPIRED và bỏ phiên local. Browser không lưu secret vào localStorage/sessionStorage.

## Giới hạn

Chưa xác minh live login thành công bằng tài khoản công ty. Chưa có remembered-login, 2FA/SSO, distributed session store, production hosting hoặc Windows smoke. HTML adapter cần kiểm chứng lại khi theme/layout Redmine đổi. Feature matrix đầy đủ vẫn thuộc DISC-01; không chặn scope login được người dùng ưu tiên.
