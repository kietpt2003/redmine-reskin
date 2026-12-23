# Estuary Redmine

Giao diện Redmine công ty bằng Rust + TypeScript, dùng chung cho web và Tauri desktop (macOS DMG, Windows NSIS EXE).

Bản cơ bản `0.1.0` có đăng nhập bằng tài khoản Redmine, xác minh tài khoản, giữ phiên, kiểm tra kết nối và đăng xuất. Đã có thêm tab Lịch (sửa issue, log time) và tab Dự án. Redmine công ty cố định tại https://redmine.estuary.solutions/.

Hướng dẫn đầy đủ cho server, web, desktop debug, build và xử lý lỗi: [Hướng dẫn sử dụng](docs/HUONG-DAN-SU-DUNG.md).

Hướng dẫn deploy và CI: [Cloudflare Pages/Tunnel + GitHub desktop builds](docs/CLOUDFLARE-VA-GITHUB.md).

## Web online không cần server local

Backend web đã có bản Cloudflare Worker với SQLite Durable Objects, nối Pages bằng service binding. Xem [hướng dẫn Worker](docs/CLOUDFLARE-WORKER.md) để deploy backend trước Pages. Không cần Tunnel, GATEWAY_ORIGIN hoặc domain riêng; desktop Rust giữ nguyên. Cấu hình đang kiểm chứng local/fixture, chưa deploy hoặc login production trong WORKER-01.

## Chạy web

Cần Node.js >= 22.19, npm >= 10 và Rust theo `rust-toolchain.toml`. Chạy ở thư mục gốc:

```sh
npm ci
npm run dev
```

Mở **http://localhost:5173** và nhập tài khoản Redmine công ty ngay trên giao diện. Lệnh `dev` chạy Vite + Rust gateway; lần đầu Cargo cần tải crate và biên dịch. Dừng bằng Ctrl-C. Giữ đúng hostname `localhost` vì gateway kiểm tra origin.

Nếu chạy riêng hai tiến trình:

```sh
npm run dev:api
```

```sh
npm run dev:web
```

Không cần JWT hoặc gói Premium của `my-only-tool`; ứng dụng này xác thực trực tiếp với Redmine bằng cùng cơ chế form/cookie. Phiên đã có trong Chrome không tự chuyển sang app mới.

## Chạy desktop

Cần Xcode trên macOS hoặc các build tools theo [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) trên Windows. Dừng Vite web đang dùng port 5173 trước khi chạy dev desktop:

```sh
npm run dev:desktop
```

Desktop gọi Rust trực tiếp, không cần gateway. Tạo bộ cài trên từng hệ điều hành:

```sh
npm run build:desktop
```

macOS tạo app + DMG; Windows tạo NSIS installer EXE qua cấu hình platform. Có thể dùng `npm run build:desktop -- --debug --bundles app,dmg` để tạo bản thử trên macOS. Artifact mặc định trong `target/release/bundle/` hoặc `target/debug/bundle/`; nếu đặt `CARGO_TARGET_DIR`, xem bundle trong thư mục đó. Chứng chỉ ký/notarization và runner Windows chưa được cấu hình.

Bản thử local hiện tại: DMG macOS arm64 0.1.0 / build `20261223T102438Z`, trong `artifacts/0.1.0-20261223T102438Z/` cùng manifest/checksum và ảnh nhận diện mới. Đây là artifact local được Git ignore; cộng tác viên clone repo cần tự build. Xem handoff cho giới hạn kiểm chứng.

## Build web và chạy bản đã build

```sh
npm run build:web
PUBLIC_ORIGIN=http://localhost:8787 cargo run -p web-gateway
```

Mở http://localhost:8787. Rust gateway phục vụ cả UI đã build và API. Ví dụ trên dùng shell macOS/Linux; trên PowerShell đặt `$env:PUBLIC_ORIGIN = "http://localhost:8787"` trước khi chạy Cargo. Nếu dùng `npm run preview`, gateway cần `PUBLIC_ORIGIN=http://localhost:4173`.

Gateway chỉ bind `127.0.0.1:8787` mặc định. Cấu hình process environment bằng `PUBLIC_ORIGIN` và `GATEWAY_BIND` (xem `.env.example`; app không tự đọc file `.env`). Môi trường triển khai dùng origin HTTPS, reverse proxy TLS và bảo vệ kết nối tới gateway. Không điền mật khẩu vào file env. App chưa được triển khai ra ngoài.

## Cách đăng nhập và giữ phiên

1. Rust tải `/login`, lấy CSRF và cookie bằng cookie jar riêng cho từng phiên.
2. POST form Redmine với username/password và CSRF; không tự theo redirect ra host khác.
3. Đọc `/my/account`, lấy danh tính từ HTML đã xác thực. Redirect 302 không tự được coi là thành công; không phụ thuộc REST API có bật hay không.
4. Web nhận cookie app ngẫu nhiên, HttpOnly/SameSite=Strict (Secure với origin HTTPS). Cookie Redmine chỉ giữ ở Rust. Desktop giữ cookie jar trong native state.
5. Web khôi phục phiên khi reload trang, tối đa 8 giờ hoặc đến khi Redmine hết phiên. Restart gateway/app làm mất phiên. Đăng xuất loại bỏ phiên ứng dụng; phiên Redmine trên trình duyệt khác vẫn độc lập.

Mật khẩu chỉ dùng trong yêu cầu đăng nhập, không ghi file/log/localStorage và không lưu để tự đăng nhập lại. Khi hết phiên cần nhập lại. Bản cơ bản chưa hỗ trợ 2FA/SSO hoặc nhớ đăng nhập qua lần khởi động sau; UI có thông báo riêng khi gặp bước xác thực hai lớp. Lỗi quyền không tự xóa phiên. Các thao tác ghi issue/log time chưa có trong phiên bản này.

## Kiểm tra

```sh
npm run build:web
cargo test --locked
npm test
npm run check:format
npm run check:rust
npm run check:contracts
npm run check:docs
```

Playwright dùng Chrome cài sẵn, tự mở Vite khi chưa có server. Rust tests dùng Redmine giả lập trên localhost; browser tests dùng API/IPC giả lập và dữ liệu ẩn danh. Xem [handoff triển khai](docs/handoffs/AUTH-01-codex.md) để biết kết quả thực tế và giới hạn live test.

```sh
npm run probe:redmine
```

Lệnh probe chỉ GET trang đăng nhập Redmine công ty và kiểm tra trường CSRF; không gửi mật khẩu hoặc in token. Việc probe thành công không chứng minh đã đăng nhập tài khoản thật.

Sửa models trong `crates/redmine-core`, sau đó chạy `npm run contracts` để cập nhật TypeScript types; `npm run check:contracts` phát hiện contract drift. Commit `Cargo.lock` và `package-lock.json` khi tạo commit dự án; dùng npm làm package manager duy nhất.

## Logo và icon

Logo nguồn nằm ở `docs/logo/favicon.ico` do chủ dự án cung cấp. Web dùng favicon gốc và PNG chuyển định dạng, giao diện dùng cyan/navy; app desktop dùng ICNS/ICO sinh từ cùng logo. Icon thao tác là SVG tại `apps/web/src/Icon.tsx`.

Kết quả và artifact thương hiệu được ghi trong [handoff BRAND-01](docs/handoffs/BRAND-01-codex.md).

Trên macOS, chạy `npm run icons` để đồng bộ lại asset từ ICO bằng `sips` và Tauri CLI. Trên Windows/Linux, xuất PNG từ ICO trước rồi chạy `npm run icons -- path/to/logo.png`. Script giữ nguyên file ICO nguồn và alpha, chỉ chuyển định dạng/căn giữa trong khung vuông; nguồn hiện tại 67×68 nên icon lớn là ảnh phóng từ nguồn này. Sau khi đồng bộ, build lại desktop để icon mới vào bộ cài.

## Cộng tác

- [AGENTS.md](AGENTS.md) và [CLAUDE.md](CLAUDE.md): hai entrypoint cùng quy trình.
- [Quy tắc chung](docs/WORKING-AGREEMENT.md): nhận task, phạm vi file, worktree, review, handoff.
- [Checklist và bảng điều phối duy nhất](PROJECT-CHECKLIST.md).
- [Kiến trúc và nguồn tham khảo](docs/ARCHITECTURE.md).
- [Mẫu task](docs/tasks/TEMPLATE.md) và [mẫu bàn giao](docs/handoffs/TEMPLATE.md).

Các tài liệu không tự khởi chạy agent. Coordinator tạm thời là Codex trong phiên dựng nền tảng; remote Git và reviewer độc lập vẫn cần bổ sung trước khi nhiều writer cùng làm việc.

## Calendar

Sau khi đăng nhập, chọn **Calendar** ở menu. Chọn tháng, dự án, status hoặc tìm issue; các thẻ hiện Status/Progress, cho phép sửa và **Log time** ngay trên issue. Ngày xanh đã log đủ 8h, ngày hồng chưa đủ. Tổng giờ/ngày luôn tính trên toàn bộ time log cá nhân; mục tiêu tháng = T2–T6 × 8h, chưa trừ lễ/nghỉ phép.

**Tự động Done / Resolved · Progress 100%** chỉ cập nhật những issue duy nhất đang hiển thị trong tháng/bộ lọc hiện tại. Issue đã hoàn tất được bỏ qua; status lấy từ workflow thực tế. Có hàng đợi, tiến độ và lỗi riêng từng issue. Thao tác chỉ chạy khi bấm nút.

Calendar hiện hiển thị issue có time log của bạn; issue chưa log time chưa xuất hiện. Xem [hợp đồng CAL-01](docs/decisions/CAL-01.md) và [bàn giao](docs/handoffs/CAL-01-codex.md) về kiểm chứng và giới hạn. Chạy Chrome tests ở port riêng khi dev server đang mở: `PLAYWRIGHT_PORT=5193 npm test`.
