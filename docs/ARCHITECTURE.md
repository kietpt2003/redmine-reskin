# Kiến trúc và phạm vi

## Quyết định khởi đầu

Dùng React + TypeScript + Vite cho UI dùng chung; Tauri 2 + Rust đóng gói desktop; Rust workspace cho Redmine client/domain và Axum web gateway. Nền tảng đăng nhập đã triển khai ở bản 0.1.0; phiên bản dependency được khóa trong package-lock.json/Cargo.lock, Rust toolchain được pin. Xem README để chạy và `docs/decisions/AUTH-01.md` cho quyết định xác thực.

```text
apps/web/                  UI TypeScript dùng cho web và desktop
apps/desktop/src-tauri/    Tauri shell, commands, capabilities, packaging
crates/redmine-core/      models, domain, error và hợp đồng dùng chung
crates/redmine-client/    HTTP/session/CSRF/Redmine adapter bằng Rust
crates/web-gateway/       Rust HTTP API phục vụ web, auth theo từng user
packages/contracts/      TypeScript types sinh từ contract đã thống nhất
packages/ui/             dự kiến tách design system khi cần; chưa tạo
tests/                   fixtures ẩn danh, integration và E2E
docs/                    discovery, thiết kế, quyết định, task và handoff
```

Web UI → HTTP API của Rust gateway → Redmine. Desktop UI → Tauri commands → Rust client → Redmine. UI gọi cùng interface transport; không dùng trực tiếp Tauri API trong domain/UI dùng chung. Cookie Redmine giữ ở Rust/server, không trả credential upstream về JavaScript. Browser cần phiên của gateway riêng với cookie HttpOnly/Secure và cơ chế chống CSRF thích hợp.

Backend Redmine hiện tại là nguồn dữ liệu chuẩn. Ứng dụng mới giữ nguyên project, workflow, quyền và field upstream. Dùng REST khi được hỗ trợ; chỉ dùng HTML adapter cho tính năng không có API sau khi khảo sát, có fixture/parser test và lỗi rõ khi HTML đổi. Gateway giới hạn origin Redmine đã cấu hình, xác minh TLS, ngăn redirect mang credential sang host khác và cách ly session/cache theo user.

Không mặc định cookie của Chrome có thể dùng ở Tauri. Bản cơ bản yêu cầu nhập username/password trong app mới, dùng CSRF/cookie để đăng nhập trực tiếp và xác minh `/my/account`. Web giữ opaque app cookie; Rust giữ upstream cookie jar trong RAM, tối đa 8 giờ cho phiên gateway. Desktop giữ jar trong native state. Không lưu password hoặc credential ra đĩa; remembered-login/OS credential store/secret store chỉ triển khai khi thêm giữ phiên qua restart. Khi hết phiên, yêu cầu nhập lại; không tự đăng nhập lại bằng password lưu sẵn.

## Phạm vi chức năng để khảo sát

- [ ] Đăng nhập/kết nối, profile, hết phiên, đăng xuất, quyền theo project.
- [ ] Dashboard/My page, projects, issue list, search, filter, sort, pagination, saved queries.
- [ ] Issue detail, history/comments, attachments, quan hệ cha/con, tạo/sửa issue và custom fields theo workflow.
- [ ] Time tracking, Calendar, Gantt và báo cáo theo quyền.
- [ ] Wiki, Documents, Files, News, Activity, Versions/Roadmap, repository và quản trị: lập ma trận hiện có; triển khai hoặc ghi rõ giai đoạn sau cùng phương án mở trang gốc.
- [ ] UI tiếng Việt/Anh, bàn phím, accessibility, responsive và các trạng thái loading/empty/error/permission denied.

MVP dự kiến: kết nối + projects + issue list/detail/create/edit/comment/attachments + log time + calendar. DISC-01 kiểm chứng nhu cầu và feature matrix trước khi chốt parity; không gọi đây là thay thế đầy đủ Redmine khi các module còn thiếu.

## Nguồn tham khảo đã kiểm tra ngày 2026-12-23

- Redmine: https://redmine.estuary.solutions/ — công cụ web không truy cập được, nhưng HTTP từ máy local và Rust probe đã GET `/login` thành công, xác nhận form có CSRF/username/password. Chưa khảo sát UI sau đăng nhập hoặc xác minh live login tài khoản thật.
- `/Volumes/KINGSTON/SOURCE/my-only-tool/src/services/apiRedmine.ts`: client gọi backend `/login` và các endpoint nghiệp vụ.
- `/Volumes/KINGSTON/SOURCE/my-only-tool/src/store/RedmineUserStore.ts`: trạng thái profile và đăng nhập Redmine.
- `/Volumes/KINGSTON/SOURCE/ConvertLocaleKeyToExcel/src/controllers/redmine.controller.ts`: `performRedmineLogin` lấy CSRF/cookie, POST đăng nhập và lưu session; cần xác minh user hiện tại sau redirect khi port.
- `/Volumes/KINGSTON/SOURCE/ConvertLocaleKeyToExcel/src/middleware/redmine.ts`: dùng lại session, phát hiện login HTML/redirect và đăng nhập lại có giới hạn cho GET.
- `/Volumes/KINGSTON/SOURCE/ConvertLocaleKeyToExcel/src/routes/redmine.routes.ts`: routes nằm sau auth/access middleware của công cụ cũ. Không giả định có thể tái sử dụng các route này công khai.

Các path trên là nguồn local tham khảo, không phải dependency runtime và có thể khác trên máy cộng tác viên. Không thay đổi hai repo nguồn. Luồng đã port trong crate `redmine-client`, kiểm chứng bằng Redmine giả lập và public login probe; chưa xác minh login/live API bằng tài khoản công ty.

## Calendar (CAL-01)

Calendar time log đã có bộ lọc tháng/dự án/status, tổng giờ cá nhân theo ngày, sửa issue và cập nhật Done/Resolved + Progress 100% theo workflow. Gateway/Tauri dùng cùng client Rust và contract sinh tự động; [CAL-01](decisions/CAL-01.md) mô tả endpoint, scope cập nhật, CSRF/lock và giới hạn kiểm chứng fixture. Chưa xác minh live đọc/ghi bằng tài khoản công ty.

## Build và phát hành

- [ ] Web: build UI TypeScript và triển khai cùng Rust gateway/proxy theo hợp đồng; xác minh origin/cookie ở môi trường thật.
- [ ] macOS: runner macOS tạo DMG, xác định Apple Silicon/Intel, ký và notarize cho bản phân phối.
- [ ] Windows: runner Windows tạo NSIS installer `.exe`, kiểm tra WebView2 và chữ ký cho bản phân phối.
- [ ] CI: typecheck/lint/test/build, fmt/clippy/test Rust, contract drift check, E2E và artifact manifest; pin toolchain và dependency phù hợp khi scaffold.
- [ ] Version/build ID thống nhất web, Rust và Tauri; checksum, release notes và smoke test cài/chạy/nâng cấp/gỡ trên từng OS.

Tham khảo chính thức: [Tauri distribution](https://v2.tauri.app/distribute/), [DMG](https://v2.tauri.app/distribute/dmg/), [Windows installer](https://v2.tauri.app/distribute/windows-installer/). Đã build app/DMG phát triển trên macOS arm64 và khởi chạy app; chưa có ký Developer ID/notarization, Windows runner/EXE hoặc triển khai web. Xem handoff AUTH-01 để biết artifact và kiểm chứng cụ thể.

## DEPLOY-01 — Cloudflare/GitHub (cấu hình, chưa live)

Pages phục vụ UI và advanced-mode Worker proxy /api cùng origin qua Tunnel tới gateway Rust riêng trên 127.0.0.1:8788. Desktop vẫn gọi native Rust. [DEPLOY-01](decisions/DEPLOY-01.md) mô tả config/credentials/origin và [hướng dẫn](CLOUDFLARE-VA-GITHUB.md) có lệnh vận hành. GitHub Actions cấu hình build debug/release DMG arm64/Intel và NSIS x64 với manifest/checksum, chưa chạy runners thực. Không đồng nghĩa WEB-01/CI-01/REL-01 đã DONE.

## WORKER-01 — Web serverless theo yêu cầu chủ dự án

Web online dùng Pages → service binding REDMINE_BACKEND → TypeScript Worker → Redmine. SQLite Durable Objects giữ phiên riêng tối đa8h (cookie/API key, không password), có alarm/expiry/logout; không cần gateway local, Tunnel hoặc domain riêng. Đây là ngoại lệ edge backend TypeScript được chủ dự án yêu cầu; các contract vẫn sinh từ Rust và desktop/native/local Axum giữ nguyên. [Decision](decisions/WORKER-01.md) mô tả API parity, bảo vệ origin/CSRF/cookie, storage retention và giới hạn Free. [Hướng dẫn](CLOUDFLARE-WORKER.md) có thứ tự deploy Worker trước Pages. Chưa đánh dấu live DONE từ fixture/local smoke.
