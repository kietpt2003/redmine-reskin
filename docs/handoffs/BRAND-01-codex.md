# BRAND-01 — Logo, màu và icon

Ngày: 2026-12-23. Owner/coordinator: Codex / phiên cập nhật thương hiệu. Workspace gốc, một writer, chưa có Git. Self-review; chưa có reviewer độc lập.

## Kết quả

- Dùng `docs/logo/favicon.ico` do chủ dự án cung cấp. Giữ nguyên nguồn; web favicon là bản sao byte-for-byte, logo PNG giữ alpha và hình gốc.
- Thay mark ba vạch bằng logo cyan thật ở loading, login và sidebar. Đổi theme-color, palette cyan/navy, gradient, button, border, card và các trạng thái hiển thị.
- SVG icon thống nhất cho navigation, server, mở link, xem/ẩn password, đăng nhập, kiểm tra kết nối, đăng xuất và ghi chú bảo vệ phiên. Giữ các accessible label.
- Tạo lại icon PNG/ICNS/ICO cho Tauri bằng `npm run icons`. Script chỉ chuyển định dạng và căn giữa logo, không vẽ lại; nguồn ICO là 67×68 nên xuất kích thước lớn không tạo thêm chi tiết.
- Không thay đổi logic Rust/xác thực. Browser test chỉ cập nhật accessible name của link sau khi thay ký tự mũi tên bằng SVG.

## Kiểm chứng

| Kiểm tra | Kết quả |
| --- | --- |
| `npm run icons` | PASS: web PNG/favicon và desktop PNG/ICNS/ICO |
| `cmp docs/logo/favicon.ico apps/web/public/favicon.ico` | PASS: giống nguyên bản |
| `npm run build:web` | PASS: TypeScript và Vite production build |
| `npm test` | PASS: 8 tests có sẵn, Chrome, API/IPC giả lập |
| `npm run check:format` | PASS: Prettier và rustfmt |
| Visual desktop/mobile/dashboard | Đã xem ảnh 1440×960 / 390×844 và dashboard giả lập; logo load, không có horizontal overflow |
| DMG mới | PASS: macOS arm64 debug app + DMG build 20261223T102438Z |

## Artifact

Thư mục local `artifacts/0.1.0-20261223T102438Z/` có `Estuary-Redmine_0.1.0_macos-arm64.dmg`, `manifest.json` và ảnh `brand-desktop.png`, `brand-mobile.png`, `brand-dashboard.png`. SHA-256 DMG: `a641bea27b2e00ff4219fea081b50dbc45948ec50ec6d85bca7c0780f692c8dc`. Build ID mới phân biệt với bản đăng nhập ban đầu; version app vẫn 0.1.0. Các artifact local được Git ignore.

## Giới hạn

Chưa chạy native smoke/login bằng tài khoản thật cho bản thương hiệu mới, chưa có Windows EXE build hoặc Developer ID/notarization. Web local nhận asset mới qua Vite; app đang mở từ bản cũ cần dùng bản build mới để nhận logo/theme mới. Artifact trước đó được giữ nguyên.
