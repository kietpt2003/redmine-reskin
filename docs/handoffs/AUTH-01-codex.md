# AUTH-01 / FND-01 — Bàn giao nền tảng đăng nhập

Ngày: 2026-12-23. Owner/coordinator: Codex / phiên triển khai đăng nhập.
Branch/base/head: workspace chưa có Git; không tạo commit/remote. Reviewer: self-review và kiểm tra tự động; chưa có reviewer độc lập.

## Kết quả

- React/TypeScript/Vite: trang login, pending/error/password visibility, account overview, kiểm tra kết nối, logout; responsive web/desktop.
- Rust core/client: contract types sinh cho TypeScript, CSRF/form login, cookie jar riêng, redirect cùng origin và identity verification qua HTML. Không cần REST API cho basic auth.
- Axum gateway: cookie app HttpOnly/SameSite, Secure theo HTTPS origin, POST origin check, rate limit, bounded in-memory sessions và TTL 8 giờ; serving web build cùng API.
- Tauri: native auth state, commands/capability cho main local window, CSP và opener chỉ URL công ty, cấu hình DMG/macOS và NSIS EXE/Windows.
- Scripts: dev chạy hai service và dừng process tree, build/check/contracts/probe; npm + Cargo lockfiles, toolchain, format, tài liệu dùng thực tế.

## Bằng chứng

| Kiểm tra | Lệnh / môi trường | Kết quả |
| --- | --- | --- |
| TypeScript + web production build | `npm run build:web` | PASS |
| Rust auth + gateway integration | `CARGO_TARGET_DIR=/private/tmp/redmine-reskin-target cargo test --locked` | PASS: 12 tests, upstream giả lập localhost; cookie rotation, isolation, logout và expiry roundtrip |
| Browser UI và native transport | `npm test` | PASS: 8 tests, Chrome; API/IPC giả lập, không phải live login |
| Rust lint | `CARGO_TARGET_DIR=/private/tmp/redmine-reskin-target cargo clippy --workspace --all-targets --all-features --locked -- -D warnings` | PASS, gồm custom-protocol |
| Live login form | `CARGO_TARGET_DIR=/private/tmp/redmine-reskin-target cargo run -p redmine-client --bin probe-redmine --locked` | PASS: GET form công ty, CSRF hiện diện; không gửi credentials |
| macOS desktop | `CARGO_TARGET_DIR=/private/tmp/redmine-reskin-target npm run build:desktop -- --debug --bundles app,dmg` | PASS: app + DMG arm64; UI assets được embed, app đã mở bằng Launch Services; chưa xác minh login thật trong native WebView |
| DMG integrity | `hdiutil verify` trên artifact bàn giao | PASS: image checksum VALID |
| Contract/format/docs | `npm run check:contracts`, `npm run check:format`, `python3 scripts/check_project_config.py` | PASS: contracts khớp; Prettier/rustfmt đạt; 11 docs, 17 task không có vòng lặp |
| Bản web production chạy thật | Chrome headless → gateway tạm `localhost:8788`, PUBLIC_ORIGIN tương ứng | PASS: UI/CSP, anonymous session, POST origin, validation và logout; không gửi credentials upstream |
| UI thực trên web local | Chrome headless desktop 1440×960 và mobile 390×844 | PASS: render, không có JS error; ảnh nằm cùng artifact |
| Live login tài khoản công ty | Chưa có credentials trong app mới | Chưa thực hiện; người dùng nhập trực tiếp UI local |

## Giới hạn và bước tiếp theo

Chưa có project/issue screens, remembered-login sau restart, 2FA/SSO, CI, signed/notarized distribution, Windows build/smoke hoặc web deployment. Web session trong RAM tối đa 8 giờ; desktop session đến khi app/upstream hết phiên. Không lưu password để tự đăng nhập lại. Không thay đổi dữ liệu issue/time entry trên production.

`npm run dev` cung cấp http://localhost:5173. Chạy `npm run dev:desktop` khi port 5173 trống hoặc mở app đã build để nhập tài khoản. Xem README và quyết định `docs/decisions/AUTH-01.md`. Coordinator giữ task REVIEW đến khi có review độc lập và live login; không đánh dấu AUTH-01 hoàn tất chỉ từ mock.

## Artifact bàn giao

Version `0.1.0`, build ID `20261223T094717Z`, debug macOS arm64. File trong `artifacts/0.1.0-20261223T094717Z/` (được Git ignore):

- `Estuary-Redmine_0.1.0_macos-arm64.dmg`, SHA-256: `14bfd59e52189856164b56f18e1c28dd292de7df91006087f2be001b4ddc4e5c`.
- `manifest.json`: version/build ID, source fingerprint, checksum và giới hạn kiểm chứng.
- `login-desktop.png`, `login-mobile.png`: ảnh UI trước đăng nhập, không có dữ liệu tài khoản.

`codesign -dv` xác nhận binary chỉ có chữ ký ad-hoc/linker, chưa có Developer ID/TeamIdentifier hoặc notarization. Windows có cấu hình NSIS, chưa tạo EXE hoặc smoke trên Windows. Dịch vụ local cuối được khởi động lại từ source đã kiểm thử. File `docs/logo/favicon.ico` xuất hiện trong workspace được giữ nguyên, không nằm trong các file do lượt triển khai này chỉnh sửa.
