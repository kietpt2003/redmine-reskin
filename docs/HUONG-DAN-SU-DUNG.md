# Hướng dẫn sử dụng và chạy Redmine Reskin

Áp dụng cho source hiện tại, phiên bản 0.1.0. Các lệnh chính dưới đây dùng Terminal macOS (zsh/bash). Luôn chạy từ thư mục gốc chứa `package.json` và `Cargo.toml`.

## Web online bằng Cloudflare Worker

Muốn web kết nối Redmine mà không chạy server trên máy, dùng [hướng dẫn Pages + Worker](CLOUDFLARE-WORKER.md). Các lệnh bên dưới là phát triển local/desktop và vẫn được giữ nguyên.

## 1. Chọn cách chạy

| Nhu cầu | Lệnh chính | Cần mở gì? |
| --- | --- | --- |
| Chạy server và web để phát triển | `PUBLIC_ORIGIN=http://127.0.0.1:5173 npm run dev` | Trình duyệt tại http://127.0.0.1:5173 |
| Chạy riêng backend | `PUBLIC_ORIGIN=http://127.0.0.1:5173 npm run dev:api` | Giữ terminal này chạy, mở terminal khác chạy web |
| Chạy riêng frontend web | `npm run dev:web` | Cần backend đang chạy để đăng nhập/dùng dữ liệu |
| Chạy app desktop debug, tự cập nhật khi sửa code | `npm run dev:desktop` | Cửa sổ Estuary Redmine tự mở |
| Build app macOS debug dùng UI đã build | `npm run build:desktop -- --debug --bundles app` | Mở `.app` trong `target/debug/bundle/macos/` |

**Chọn chạy web hoặc app desktop debug tại một thời điểm.** Cả hai đều dùng Vite port 5173. Khi chuyển cách chạy, nhấn `Ctrl+C` ở terminal cũ trước.

Backend mặc định dùng port **8787**. Desktop gọi Rust qua Tauri nên không cần chạy `dev:api`.

## 2. Chuẩn bị lần đầu

### 2.1. Vào đúng thư mục

```sh
cd /Volumes/KINGSTON/SOURCE/redmine-reskin
```

Nếu clone/move source sang nơi khác, thay đường dẫn bằng thư mục thực tế. Mỗi terminal mới đều phải vào thư mục này trước khi chạy lệnh.

### 2.2. Kiểm tra công cụ

```sh
node --version
npm --version
rustup --version
rustc --version
cargo --version
```

Yêu cầu của repo:

- Node.js **>= 22.12.0**, npm **>= 10**.
- Rust **1.100.1**, được pin trong `rust-toolchain.toml`.
- Với desktop macOS: Xcode và công cụ build của Apple đã được cài đặt/cấu hình.
- Google Chrome nếu chạy browser tests; Python 3 nếu chạy kiểm tra tài liệu.

Nếu đã có rustup, cài toolchain của repo bằng:

```sh
rustup toolchain install 1.100.1 --profile minimal --component rustfmt --component clippy
```

Kiểm tra công cụ Apple:

```sh
xcode-select -p
xcodebuild -version
```

Nếu thiếu Command Line Tools:

```sh
xcode-select --install
```

Nếu đã cài Xcode ở `/Applications/Xcode.app` nhưng đang chọn sai thư mục developer:

```sh
sudo xcode-select --switch /Applications/Xcode.app/Contents/Developer
sudo xcodebuild -license accept
```

### 2.3. Cài dependency

```sh
npm ci
cargo fetch --locked
```

Chạy lại `npm ci` khi dependency/`package-lock.json` thay đổi. Cargo tự biên dịch Rust khi chạy; lần đầu có thể lâu hơn các lần sau.

## 3. Chạy cả server và web bằng một lệnh

```sh
cd /Volumes/KINGSTON/SOURCE/redmine-reskin
PUBLIC_ORIGIN=http://127.0.0.1:5173 npm run dev
```

Mở **http://127.0.0.1:5173**.

Lệnh này chạy hai tiến trình:

- Vite phục vụ UI tại `127.0.0.1:5173`.
- Rust `web-gateway` phục vụ API tại `127.0.0.1:8787`.

Giữ terminal mở trong lúc sử dụng. Nhấn **Ctrl+C** để dừng cả hai tiến trình. Nếu một tiến trình lỗi/thoát, script sẽ dừng tiến trình còn lại.

Nếu muốn dùng lệnh ngắn mặc định:

```sh
npm run dev
```

Khi chưa đặt `PUBLIC_ORIGIN`, gateway mặc định chấp nhận **http://localhost:5173**. Vì vậy phải mở đúng http://localhost:5173, kể cả khi Vite in địa chỉ `127.0.0.1`.

**Hostname phải khớp `PUBLIC_ORIGIN`.** `localhost` và `127.0.0.1` là hai origin khác nhau; dùng sai có thể xem được trang nhưng bị từ chối khi đăng nhập hoặc lưu issue.

## 4. Chạy server và web riêng ở hai terminal

### Terminal 1 — Rust server/API

```sh
cd /Volumes/KINGSTON/SOURCE/redmine-reskin
PUBLIC_ORIGIN=http://127.0.0.1:5173 npm run dev:api
```

Lệnh tương đương khi cần chạy Cargo trực tiếp:

```sh
PUBLIC_ORIGIN=http://127.0.0.1:5173 cargo run -p web-gateway
```

Log khởi động thành công có dạng:

```text
Redmine gateway listening on http://127.0.0.1:8787; app origin: http://127.0.0.1:5173
```

### Terminal 2 — Web/Vite

```sh
cd /Volumes/KINGSTON/SOURCE/redmine-reskin
npm run dev:web
```

Mở **http://127.0.0.1:5173**. Vite chuyển các request `/api` sang backend port 8787.

### Terminal 3 — Kiểm tra server nếu cần

```sh
curl --noproxy '*' http://127.0.0.1:8787/api/health
curl --noproxy '*' http://127.0.0.1:5173/api/health
```

Response mong đợi:

```json
{"status":"ok","version":"0.1.0"}
```

Health thành công chỉ xác nhận server/API hoạt động, chưa xác nhận đăng nhập hoặc truy cập được dữ liệu Redmine.

Khi sửa code Rust ở chế độ này, nhấn `Ctrl+C` rồi chạy lại **Terminal 1**; `dev:api` không có file watcher. Sửa UI TypeScript/CSS được Vite cập nhật tự động.

## 5. Chạy app desktop ở chế độ debug

Dừng `npm run dev` hoặc `npm run dev:web` đang dùng port 5173 trước. Sau đó chạy:

```sh
cd /Volumes/KINGSTON/SOURCE/redmine-reskin
npm run dev:desktop
```

Tauri sẽ tự:

1. Chạy `npm run dev:web` để phục vụ UI.
2. Biên dịch Rust ở dev/debug profile.
3. Mở cửa sổ **Estuary Redmine**.
4. Theo dõi thay đổi UI/Rust trong lúc phát triển.

**Không cần chạy `npm run dev:api` cho desktop.** Không mở thêm một `dev:web` khác vì Tauri đã khởi động nó.

Muốn xem thêm log của Tauri CLI:

```sh
npm run dev:desktop -- --verbose
```

Xem log Rust/CLI ngay tại terminal chạy app. Khi cần backtrace cho Rust panic:

```sh
RUST_BACKTRACE=1 npm run dev:desktop -- --verbose
```

Nhấn **Ctrl+C** tại terminal để dừng phiên debug. Khởi động lại app sẽ cần đăng nhập lại vì phiên native giữ trong RAM.

## 6. Build app debug trên macOS

Chạy khi muốn mở app dùng UI đã build, không cần Vite hay gateway:

```sh
cd /Volumes/KINGSTON/SOURCE/redmine-reskin
npm run build:desktop -- --debug --bundles app
```

Mở app vừa build:

```sh
open "target/debug/bundle/macos/Estuary Redmine.app"
```

Muốn xem stdout/stderr trực tiếp trong terminal, chạy executable trong bundle:

```sh
"target/debug/bundle/macos/Estuary Redmine.app/Contents/MacOS/redmine-desktop"
```

Muốn tạo thêm DMG debug:

```sh
npm run build:desktop -- --debug --bundles app,dmg
```

Tìm artifact:

```sh
find target/debug/bundle -maxdepth 3 -type f -name '*.dmg'
```

Các đường dẫn trên giả định không đặt `CARGO_TARGET_DIR` hoặc target cross-compile. Nếu có đặt, dùng thư mục output mà Tauri in ra sau build.

`dev:desktop` dùng Vite và hỗ trợ cập nhật code trong lúc chạy. App build debug dùng UI đã đóng gói; muốn nhận thay đổi mới phải build lại. Bản debug local chưa phải bộ cài phát hành đã ký/notarize.

## 7. Build web và chạy bằng Rust server

Cách này không chạy Vite, Rust phục vụ cả UI và API trên một port:

```sh
cd /Volumes/KINGSTON/SOURCE/redmine-reskin
npm run build:web
PUBLIC_ORIGIN=http://127.0.0.1:8787 npm run dev:api
```

Mở **http://127.0.0.1:8787**.

Sau khi sửa UI, chạy lại `npm run build:web` rồi tải lại trang. Sau khi sửa Rust, khởi động lại server.

Nếu muốn xem bản build qua Vite preview, dùng hai terminal:

Terminal 1:

```sh
PUBLIC_ORIGIN=http://127.0.0.1:4173 npm run dev:api
```

Terminal 2:

```sh
npm run build:web
npm run preview
```

Mở **http://127.0.0.1:4173**. Đổi giữa dev/preview/single-server cần dừng backend cũ để chạy lại với `PUBLIC_ORIGIN` tương ứng.

## 8. Đăng nhập và sử dụng Calendar

1. Mở web hoặc app, nhập tài khoản Redmine công ty trên giao diện rồi chọn **Đăng nhập**.
2. Chọn **Calendar** ở menu.
3. Chọn tháng, dự án, status; dùng ô tìm issue để tìm theo ID/tên/ghi chú. Có bộ lọc ngày đủ/chưa đủ 8 giờ.
4. Mỗi thẻ hiển thị giờ đã log, Status, Progress. Chọn **Sửa**, hoặc bấm trực tiếp Status/Progress để chỉnh trường tương ứng rồi lưu.
5. Chọn **Chi tiết issue** để xem người phụ trách, ưu tiên và ngày bắt đầu/hạn hoàn thành.
6. Muốn hoàn tất hàng loạt, đặt bộ lọc trước rồi bấm **Tự động Done / Resolved · Progress 100%**. Theo dõi hàng đợi, tiến độ và kết quả từng issue.

Quy tắc hiển thị/cập nhật:

- Calendar hiển thị time log của chính tài khoản theo tháng. Issue chưa có time log của bạn chưa xuất hiện.
- Ngày xanh: tổng log **>=8 giờ**. Ngày hồng: chưa đủ 8 giờ; ngày làm việc đã đến hạn nhưng chưa log cũng có màu hồng. Ngày tương lai/cuối tuần chưa log có màu trung tính.
- Tổng giờ ngày/tháng luôn tính trên toàn bộ time log cá nhân, kể cả khi lọc bớt thẻ issue. Mục tiêu tháng = số ngày T2–T6 × 8h, chưa trừ lễ/nghỉ phép.
- Bulk chỉ xử lý các issue duy nhất đang hiển thị trong tháng và bộ lọc hiện tại. Issue đã Done/Resolved và 100% được bỏ qua; chỉ ghi các trường chưa đúng.
- Status được chọn từ workflow thực tế: ưu tiên Done, sau đó Resolved. Workflow không cho phép sẽ báo lỗi riêng; các issue khác tiếp tục được xử lý.
- Thao tác bulk chỉ chạy khi bấm nút. Trong lúc chạy, bộ lọc/điều hướng/sửa được khóa để giữ nguyên phạm vi.
- Đây là thao tác ghi lên Redmine thật khi dùng tài khoản thật. Chỉ bấm sau khi kiểm tra đúng tháng và tập issue cần cập nhật.
- Web và desktop có phiên riêng. Restart server/app làm mất phiên; mật khẩu không được lưu để tự đăng nhập lại.

## 9. Biến môi trường

| Biến | Mặc định | Công dụng |
| --- | --- | --- |
| `PUBLIC_ORIGIN` | `http://localhost:5173` | Origin web được gateway chấp nhận; phải khớp URL trình duyệt, không có dấu `/` cuối |
| `GATEWAY_BIND` | `127.0.0.1:8787` | Địa chỉ và port backend lắng nghe |
| `PLAYWRIGHT_PORT` | `5173` | Port Vite dùng khi chạy browser tests |
| `RUST_BACKTRACE` | Chưa bật | Đặt `1` để xem backtrace khi Rust panic |

`.env.example` chỉ là tài liệu tham khảo. **Ứng dụng không tự đọc `.env`**; tạo file `.env` rồi sửa giá trị trong đó chưa làm thay đổi cấu hình khi chạy.

Đặt biến cho riêng một lệnh bằng `PUBLIC_ORIGIN=... npm run ...` như các ví dụ trên. Hoặc đặt cho terminal hiện tại:

```sh
export PUBLIC_ORIGIN=http://127.0.0.1:5173
export GATEWAY_BIND=127.0.0.1:8787
npm run dev
```

Xóa cấu hình đã export khi muốn về mặc định:

```sh
unset PUBLIC_ORIGIN
unset GATEWAY_BIND
```

Nếu đổi `GATEWAY_BIND` sang port khác, web Vite hiện vẫn proxy về **8787** theo `apps/web/vite.config.ts`; phải đồng bộ proxy hoặc dùng cách chạy UI đã build trên cùng server. Chỉ đổi biến môi trường backend chưa đủ để web dev kết nối được.

## 10. Xử lý lỗi thường gặp

### 10.1. Address already in use / AddrInUse / code 48

Kiểm tra tiến trình đang nghe trên từng port:

```sh
lsof -nP -iTCP:5173 -sTCP:LISTEN
lsof -nP -iTCP:8787 -sTCP:LISTEN
```

- Lỗi Vite nhắc 5173: có frontend/dev server khác đang chạy.
- Vite đã in URL thành công nhưng Rust `web-gateway` báo `AddrInUse`: kiểm tra backend **8787**.
- Ưu tiên quay lại terminal cũ và nhấn `Ctrl+C`.

Nếu không còn terminal cũ, xác nhận COMMAND/PID đúng tiến trình cần dừng trong kết quả `lsof`. Sau đó chạy lệnh sau, nhập PID đó và nhấn Enter:

```sh
read -r REDMINE_PORT_PID
kill -TERM "$REDMINE_PORT_PID"
```

Kiểm tra lại bằng `lsof` rồi chạy lại đúng một chế độ web hoặc desktop. Không dừng toàn bộ tiến trình Node/Rust trên máy vì có thể ảnh hưởng dự án khác.

### 10.2. Trang mở được nhưng đăng nhập/lưu báo nguồn truy cập không hợp lệ

URL trên thanh địa chỉ không khớp `PUBLIC_ORIGIN`. Dừng backend rồi chạy lại với cấu hình khớp, ví dụ:

```sh
PUBLIC_ORIGIN=http://127.0.0.1:5173 npm run dev
```

Mở đúng **http://127.0.0.1:5173**.

### 10.3. Web lỗi kết nối API / proxy ECONNREFUSED

Kiểm tra backend:

```sh
curl --noproxy '*' http://127.0.0.1:8787/api/health
```

Nếu không kết nối được, đọc lỗi ở terminal Rust và khởi động lại `dev:api`, hoặc dừng phiên cũ rồi dùng `npm run dev` để chạy cả hai. Nếu đổi port backend, kiểm tra cả proxy Vite.

### 10.4. Thay đổi backend chưa có hiệu lực

`dev:api` và `dev` không tự reload Rust. Nhấn `Ctrl+C` ở terminal chạy chúng rồi chạy lại cùng lệnh/cấu hình origin. Sau đó tải lại trang và đăng nhập lại.

### 10.5. Issue báo xung đột hoặc không đủ quyền

- Xung đột: issue đã được người khác thay đổi; mở lại editor hoặc chọn tải dữ liệu mới nhất trước khi sửa tiếp.
- Không đủ quyền/workflow không hỗ trợ: kiểm tra tài khoản và workflow trên Redmine. Lỗi này không tự đăng xuất tài khoản.
- Đã lưu nhưng chưa tải lại được: tải lại dữ liệu để xác minh trước khi gửi tiếp; tránh lặp ghi chú.

### 10.6. Cargo báo đang chờ file lock

Một lệnh Cargo khác có thể đang compile cùng thư mục `target`. Đợi lệnh đó xong hoặc dừng phiên build/dev cũ nếu không còn dùng. Không xóa lockfile hay thư mục build khi tiến trình khác vẫn đang chạy.

## 11. Các lệnh kiểm tra dành cho phát triển

```sh
npm run typecheck
npm run build:web
npm run check:format
npm run check:rust
npm run check:contracts
npm run check:docs
cargo test --locked
```

Browser tests dùng Chrome cài trên máy. Chạy ở port riêng để không tranh 5173 với phiên dev:

```sh
PLAYWRIGHT_PORT=5193 npm test
```

Khi sửa Rust models/contracts:

```sh
npm run contracts
npm run check:contracts
```

Chỉnh định dạng code khi cần:

```sh
npm run format
```

`format` sửa file trực tiếp; các lệnh `check:*` chỉ kiểm tra. Tests hiện dùng Redmine/API/native giả lập, chưa thay thế việc xác minh workflow bằng tài khoản test thực tế.

## 12. Ghi chú nếu dùng Windows PowerShell

Cần toolchain desktop Windows phù hợp (Microsoft C++ Build Tools và WebView2); bản desktop Windows chưa được smoke test trong phiên triển khai hiện tại. Thay đường dẫn source bằng thư mục trên máy Windows.

PowerShell đặt biến môi trường bằng cú pháp khác macOS:

```powershell
$env:PUBLIC_ORIGIN = "http://127.0.0.1:5173"
$env:GATEWAY_BIND = "127.0.0.1:8787"
npm run dev
```

Chạy desktop debug sau khi đã dừng web:

```powershell
npm run dev:desktop
```

Build debug không tạo installer:

```powershell
npm run build:desktop -- --debug --no-bundle
```

Build debug NSIS installer trên Windows:

```powershell
npm run build:desktop -- --debug --bundles nsis
```

Output mặc định nằm dưới `target/debug/`; installer nằm dưới `target/debug/bundle/nsis/` nếu build thành công.

Chạy browser tests ở port khác:

```powershell
$env:PLAYWRIGHT_PORT = "5193"
npm test
```

Xóa các biến khi không còn dùng:

```powershell
Remove-Item Env:PUBLIC_ORIGIN -ErrorAction SilentlyContinue
Remove-Item Env:GATEWAY_BIND -ErrorAction SilentlyContinue
Remove-Item Env:PLAYWRIGHT_PORT -ErrorAction SilentlyContinue
```
