# Cloudflare deployment và GitHub builds

Hướng deploy web hiện tại đã chuyển sang **Pages + Cloudflare Worker**, không cần máy local/Tunnel/domain. Làm theo [hướng dẫn Cloudflare Worker](CLOUDFLARE-WORKER.md).

Các phần Tunnel dưới đây giữ làm tham khảo cho luồng gateway cũ. Không chạy `cloudflare:configure` hoặc điền `GATEWAY_ORIGIN` nếu dùng Worker mới.

## 1. Mô hình chạy

```text
Browser → https://<project>.pages.dev
             ├─ HTML/JS/CSS: Cloudflare Pages
             └─ /api/*: Pages Worker → HTTPS Tunnel → Rust gateway 127.0.0.1:8788 → Redmine

Desktop → Rust/Tauri trực tiếp → Redmine (không cần Pages/Tunnel)
```

Cloudflare Pages không chạy tiến trình Axum/Rust hiện tại. Backend vẫn chạy trên máy của bạn hoặc server riêng; Tunnel kết nối nó ra ngoài. Máy backend và tiến trình Tunnel phải hoạt động trong lúc dùng web. Web giữ API cùng origin Pages, cookie app vẫn HttpOnly/SameSite; không cần mở CORS hoặc chuyển credential Redmine sang JavaScript.

Port dành cho nhánh này:

| Dịch vụ                              | Port |
| ------------------------------------ | ---- |
| Rust gateway qua Tunnel              | 8788 |
| Wrangler Pages local để thử cấu hình | 8790 |
| Inspector của Wrangler local         | 9235 |

Những lệnh mới không khởi động/dừng Vite 5173 hoặc gateway dev 8787 của Claude.

## 2. Chuẩn bị công cụ và cấu hình local

Cần Node.js **>=22.19.0**, npm >=10 và Rust theo `rust-toolchain.toml`. Wrangler `4.177.0` được khóa trong package-lock; yêu cầu Node mới này chỉ thay đổi trên nhánh deploy. Máy chạy backend cần kết nối được Redmine.

```sh
npm ci
cp deploy/cloudflare.env.example .env.cloudflare.local
```

Mở `.env.cloudflare.local`, thay project slug và URL tương ứng. Không cần `export`: script Cloudflare tự đọc file này, nhưng biến đã đặt ở terminal được ưu tiên. Đây là file riêng của nhánh deploy, đã được ignore.

Ví dụ các giá trị cần điền:

```dotenv
CF_PAGES_PROJECT=ten-project-cua-ban
CF_PAGES_BRANCH=main
PUBLIC_ORIGIN=https://ten-project-cua-ban.pages.dev
GATEWAY_ORIGIN=https://url-tunnel-se-duoc-cap.trycloudflare.com
GATEWAY_BIND=127.0.0.1:8788
GATEWAY_PROXY_SECRET=
```

`GATEWAY_PROXY_SECRET` là chuỗi ngẫu nhiên từ 32 ký tự, tạo bằng `openssl rand -hex 32` rồi dán vào file. Gateway và Pages phải dùng **cùng một giá trị**. Qua Tunnel, mọi người đều đến gateway từ một địa chỉ; Worker dùng mã này để báo IP thật, nhờ đó giới hạn 10 lần đăng nhập mỗi phút tính riêng cho từng IP. Thiếu mã thì `serve:cloudflare` và `cloudflare:configure` dừng và báo lỗi (trừ khi chạy local bằng HTTP). Đổi mã thì khởi động lại gateway, chạy lại `cloudflare:configure` và `deploy:pages`.

`PUBLIC_ORIGIN` là **URL web Pages**, không phải URL Tunnel. `GATEWAY_ORIGIN` là **URL HTTPS của Tunnel**. Không thêm dấu `/` cuối, path, query hoặc credential vào hai origin này.

Cài connector trên macOS nếu chưa có:

```sh
brew install cloudflared
cloudflared --version
```

Windows có thể dùng `winget install --id Cloudflare.cloudflared` và mở terminal mới sau khi cài. Không cài service hệ thống nếu chỉ đang dùng Quick Tunnel thử nghiệm.

## 3. Quick Tunnel miễn phí, không cần domain

### Bước 1 — Đăng nhập Cloudflare và tạo Pages project (một lần)

Tài khoản Cloudflare cần cho Pages; Quick Tunnel không yêu cầu tài khoản/domain.

```sh
npm run cloudflare:login
npm run cloudflare:whoami
npm run cloudflare:project
```

`cloudflare:project` tạo project theo `CF_PAGES_PROJECT` với production branch `CF_PAGES_BRANCH` (mặc định `main`). Nếu đã tạo đúng project rồi thì bỏ qua lệnh tạo. Chọn project slug còn khả dụng để có URL `<slug>.pages.dev` tương ứng.

### Bước 2 — Terminal A: chạy backend riêng

```sh
cd /Volumes/KINGSTON/SOURCE/redmine-reskin
npm run serve:cloudflare
```

Lệnh dùng build cache riêng `.cloudflare/gateway-target` (không dùng `CARGO_TARGET_DIR` của phiên khác), chạy `cargo run --release --locked -p web-gateway`, bind `127.0.0.1:8788` và nhận `PUBLIC_ORIGIN` từ file local. Lần đầu cần biên dịch Rust; đợi log `Redmine gateway listening...`.

Kiểm tra từ terminal khác:

```sh
curl --noproxy '*' http://127.0.0.1:8788/api/health
```

### Bước 3 — Terminal B: mở Quick Tunnel

```sh
cd /Volumes/KINGSTON/SOURCE/redmine-reskin
npm run tunnel:quick
```

Lệnh tương đương:

```sh
cloudflared tunnel --no-autoupdate --url http://127.0.0.1:8788
```

Lấy URL `https://....trycloudflare.com` được in trong terminal và điền vào `GATEWAY_ORIGIN` trong `.env.cloudflare.local`. Không dùng `--allowed-mail` ở tunnel backend của mô hình proxy này: xác thực email kiểu tương tác không dùng được từ Pages Worker.

### Bước 4 — Terminal C: cấu hình runtime và deploy web

```sh
cd /Volumes/KINGSTON/SOURCE/redmine-reskin
npm run cloudflare:configure
npm run deploy:pages
```

- `cloudflare:configure` gửi ba giá trị `PUBLIC_ORIGIN`/`GATEWAY_ORIGIN`/`GATEWAY_PROXY_SECRET` vào Pages bằng `wrangler pages secret bulk`. Không đưa chúng vào JavaScript frontend.
- `deploy:pages` build UI, thêm Worker `/api`, `_routes.json` và `_headers`, rồi upload lên project/branch đã chọn.
- Script đọc root `wrangler.json`. `--project-name` dùng slug trong file local, không bắt bạn sửa source cho từng tài khoản.
- Đây là Direct Upload. Mô hình này không yêu cầu Git integration của Pages.

Mở **URL canonical** đã đặt trong `PUBLIC_ORIGIN`, ví dụ `https://ten-project-cua-ban.pages.dev`. Wrangler có thể in thêm URL deployment `<hash>.<project>.pages.dev`; API tại URL này sẽ bị từ chối vì khác canonical origin. Đó là cơ chế giữ đồng bộ origin và phiên đăng nhập.

Kiểm tra cả đường đi Pages → Tunnel → Rust:

```sh
curl https://ten-project-cua-ban.pages.dev/api/health
```

Sau đó đăng nhập trên giao diện để xác minh cookie/phiên thật. Health thành công chưa chứng minh đăng nhập hoặc quyền nghiệp vụ Redmine.

### Khi khởi động lại Quick Tunnel

Quick Tunnel đổi hostname mỗi lần mở lại. Cập nhật `GATEWAY_ORIGIN` rồi chạy lại:

```sh
npm run cloudflare:configure
npm run deploy:pages
```

Backend không cần restart nếu chỉ đổi URL Tunnel và `PUBLIC_ORIGIN` không đổi. Nếu thay URL web Pages/custom domain, phải cập nhật `PUBLIC_ORIGIN`, restart backend và cấu hình/deploy Pages lại.

### Dừng

Nhấn `Ctrl+C` riêng ở terminal backend/Tunnel đang muốn dừng. Các wrapper chuyển tiếp tín hiệu dừng cho tiến trình con. Backend ở terminal khác vẫn chạy nếu chỉ dừng Tunnel, và ngược lại. Web static vẫn có thể mở nhưng API sẽ lỗi khi một trong hai dừng.

## 4. Named Tunnel với hostname ổn định

Dùng khi đã có domain quản lý trên Cloudflare. Tunnel không thay bạn mua/gia hạn domain.

1. Trong Cloudflare dashboard, mở **Networking → Tunnels**, tạo remotely-managed tunnel.
2. Thêm published application route, ví dụ `api.example.com`, trỏ Service URL tới **http://127.0.0.1:8788** trên máy chạy connector.
3. Lấy token connector từ hướng dẫn của tunnel; lưu vào `TUNNEL_TOKEN` trong `.env.cloudflare.local` trên máy backend. Không commit hoặc gửi token vào chat/log.
4. Đặt `GATEWAY_ORIGIN=https://api.example.com`, giữ `PUBLIC_ORIGIN` là web Pages.

Chạy riêng hai terminal:

```sh
npm run serve:cloudflare
```

```sh
npm run tunnel:run
```

`tunnel:run` gọi `cloudflared tunnel --no-autoupdate run` và đọc token từ biến `TUNNEL_TOKEN`; token không nằm trong command arguments. Routing/service URL của named tunnel được quản lý trong dashboard, phải trùng port gateway.

Sau khi đổi gateway URL lần đầu:

```sh
npm run cloudflare:configure
npm run deploy:pages
```

## 5. Kiểm thử Pages local, chưa deploy public

Không cần tài khoản Cloudflare hay Tunnel để kiểm tra luồng proxy trên máy.

Terminal A — override origin cho backend local:

```sh
PUBLIC_ORIGIN=http://127.0.0.1:8790 npm run serve:cloudflare
```

Terminal B:

```sh
npm run dev:pages
```

Mở **http://127.0.0.1:8790**. Script local tự dùng binding `LOCAL_DEV=true`, public origin 8790 và gateway loopback 8788. HTTP chỉ được phép cho loopback ở chế độ local; cấu hình deploy yêu cầu HTTPS.

```sh
curl --noproxy '*' http://127.0.0.1:8790/api/health
```

Backend đang chạy với `PUBLIC_ORIGIN` Pages public cần dừng/restart bằng lệnh local trên để thử login local; không dùng chung một backend cho nhiều public origin. Khi quay lại deploy thật, dừng backend local và chạy `npm run serve:cloudflare` để lấy lại cấu hình trong file.

## 6. Deploy Pages từ GitHub Actions

Workflow `.github/workflows/cloudflare-pages.yml` chỉ chạy khi chủ động chọn **Run workflow**; không publish khi push/PR.

Tạo GitHub Environment tên **cloudflare-pages** tại repository Settings → Environments. Có thể thêm required reviewers để chặn publish trước khi người phụ trách duyệt.

Thêm Environment secrets:

| Secret                  | Giá trị                                                                  |
| ----------------------- | ------------------------------------------------------------------------ |
| `CLOUDFLARE_API_TOKEN`  | API token giới hạn đúng account, quyền Account → Cloudflare Pages → Edit |
| `CLOUDFLARE_ACCOUNT_ID` | Account ID của Pages project                                             |

Thêm Environment variables:

| Variable           | Ví dụ                                            |
| ------------------ | ------------------------------------------------ |
| `CF_PAGES_PROJECT` | `ten-project-cua-ban`                            |
| `CF_PAGES_BRANCH`  | `main` (phải khớp production branch của project) |
| `PUBLIC_ORIGIN`    | `https://ten-project-cua-ban.pages.dev`          |
| `GATEWAY_ORIGIN`   | URL HTTPS của Quick/Named Tunnel đang hoạt động  |

Thêm secret `GATEWAY_PROXY_SECRET` có cùng giá trị với file `.env.cloudflare.local` trên máy backend.

Không cần lưu `TUNNEL_TOKEN` trên GitHub: connector chạy ở máy backend. Chỉ cập nhật GitHub `GATEWAY_ORIGIN` khi Quick Tunnel đổi URL; file local không tự cập nhật GitHub variables.

Tạo Pages project một lần trước bằng CLI/dashboard. Khi workflow đã có trên default branch của repository, vào **Actions → Deploy Cloudflare Pages → Run workflow** và chọn ref muốn deploy. Workflow kiểm tra deploy tests/style, build Pages và upload bằng Wrangler đã pin.

Nếu dùng GitHub CLI sau khi workflow đã có ở default branch:

```sh
gh workflow run cloudflare-pages.yml --ref task/DEPLOY-01-cloudflare-github --repo kietpt2003/redmine-reskin
gh run list --workflow cloudflare-pages.yml --repo kietpt2003/redmine-reskin
```

Nếu chưa đưa workflow vào default branch, GitHub có thể chưa cho dispatch theo tên; đó không phải lỗi build. Dùng CLI local ở phần 3 để deploy trước hoặc tích hợp workflow theo review.

## 7. Build app macOS/Windows trên GitHub

Workflow `.github/workflows/desktop-build.yml` tạo ba bản độc lập:

| Runner           | Kiến trúc               | Artifact              |
| ---------------- | ----------------------- | --------------------- |
| `macos-15`       | Apple Silicon / aarch64 | DMG chứa app          |
| `macos-15-intel` | Intel / x86_64          | DMG chứa app          |
| `windows-2022`   | Windows x64             | NSIS installer `.exe` |

Mỗi artifact có `manifest.json` và `SHA256SUMS.txt`, ghi version, commit SHA, run ID/attempt, target, debug/release và checksum. Tên artifact có target/profile/run number để phân biệt lần build. Artifact giữ 14 ngày theo cấu hình, không tự tạo GitHub Release hoặc public link phát hành.

Workflow chạy:

- Khi push vào `main` hoặc `task/DEPLOY-01-cloudflare-github` với các file thuộc phạm vi build (mặc định **debug**).
- Khi có pull request thay đổi phạm vi build.
- Bằng Run workflow với lựa chọn **debug** hoặc **release** sau khi workflow đã có trên default branch.

Sau khi review và commit cấu hình trên đúng nhánh deploy, có thể push nhánh này để kích hoạt lần build đầu:

```sh
git branch --show-current
git push -u origin task/DEPLOY-01-cloudflare-github
```

Sau khi workflow khả dụng trên default branch, chạy thủ công bằng GitHub CLI:

```sh
gh workflow run desktop-build.yml --ref task/DEPLOY-01-cloudflare-github -f profile=debug --repo kietpt2003/redmine-reskin
gh run list --workflow desktop-build.yml --repo kietpt2003/redmine-reskin
```

Muốn release profile, thay `profile=debug` bằng `profile=release`. Release profile chỉ là chế độ tối ưu biên dịch; không đồng nghĩa app đã được ký phát hành.

Trong **Actions → Build desktop installers → chọn run → Artifacts**, tải đúng kiến trúc. Hoặc dùng run ID từ `gh run list`:

```sh
gh run download RUN_ID --repo kietpt2003/redmine-reskin --dir artifacts/github
```

Thay `RUN_ID` bằng số thực tế. macOS dùng ad-hoc signing (`-`) để đóng gói local/QA, chưa có Developer ID/notarization. Windows chưa có chứng chỉ code signing. Không cần Apple certificate/Windows signing secret cho pipeline hiện tại.

## 8. Giới hạn gói free và vận hành

- Quick Tunnel miễn phí để thử nghiệm, không có uptime guarantee, URL đổi mỗi lần chạy; giới hạn 200 request đồng thời và không hỗ trợ SSE. Mô hình API hiện tại không dùng SSE.
- Pages Functions `/api/*` tiêu thụ quota Workers của account; static assets và Functions có giới hạn khác nhau. Chọn Free plan và theo dõi dashboard; không có cấu hình tự nâng sang gói trả phí.
- GitHub standard hosted runners miễn phí cho public repository; private repository dùng quota/phí theo account. Pipeline ba OS/kiến trúc có thể dùng đáng kể số phút build. Kiểm tra visibility/quota trước khi bật build thường xuyên.
- Worker chờ gateway tối đa 100 giây (Cloudflare tự ngắt ở 125 giây); tab Dự án dừng ở 80 giây và báo thu hẹp bộ lọc.
- Giới hạn đăng nhập tính theo IP công khai: người dùng chung một mạng văn phòng vẫn chung mức 10 lần mỗi phút.
- Máy backend ngủ/tắt mạng, gateway dừng hoặc Tunnel dừng sẽ khiến login/API lỗi dù static web vẫn còn online.
- Web vẫn dùng xác thực Redmine, session/CSRF và quyền upstream. Cấu hình deploy không tự đăng nhập bằng credential lưu sẵn.

## 9. Kiểm tra và xử lý lỗi

Chạy các kiểm tra không publish:

```sh
npm run check:deploy
npm run build:pages
npm run test:pages
npm run check:docs
```

Xem command plan mà không tạo project/configure/deploy hoặc mở Tunnel:

```sh
node scripts/cloudflare.mjs project --dry-run
node scripts/cloudflare.mjs configure --dry-run
node scripts/cloudflare.mjs deploy --dry-run
node scripts/cloudflare.mjs quick --dry-run
node scripts/cloudflare.mjs serve --dry-run
```

Các plan cần project/origin hợp lệ từ file local. Dry-run không in token hoặc JSON config gửi lên Pages.

| Lỗi                                                     | Kiểm tra                                                                                                                                            |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pages API 503                                           | Có đủ `PUBLIC_ORIGIN`/`GATEWAY_ORIGIN` đã configure chưa, có mở đúng canonical domain không?                                                        |
| API 502 / Tunnel lỗi                                    | Máy backend/Tunnel có đang chạy không, service URL/port có đúng 8788 không? Worker đổi trang HTML lỗi của tunnel thành lỗi JSON cho UI.             |
| INVALID_ORIGIN khi login                                | `PUBLIC_ORIGIN` của Rust, Pages runtime và URL thanh địa chỉ phải trùng. Không dùng URL deployment hash.                                            |
| Wrangler cần Node mới                                   | Dùng Node >=22.19.0 rồi `npm ci` lại tại thư mục dự án.                                                                                           |
| Port 8788/8790 bị chiếm                                 | Kiểm tra `lsof -nP -iTCP:8788 -sTCP:LISTEN` hoặc port 8790; chỉ dừng tiến trình của phiên deploy này.                                               |
| Quick Tunnel không mở được khi đã có config cloudflared | Kiểm tra cấu hình global `~/.cloudflared` theo tài liệu; không xóa credential/config của tunnel khác.                                               |
| GitHub chưa thấy workflow                               | Workflow dispatch phải tồn tại trên default branch. Build desktop lần đầu có thể kích hoạt bằng push nhánh deploy đã commit.                        |
| Báo đăng nhập quá nhiều lần dù mới thử               | Kiểm tra `GATEWAY_PROXY_SECRET` ở gateway và Pages có trùng nhau không; nếu khác, mọi người bị tính chung một mức. |

## 10. Nguồn và mức kiểm chứng

Đã đối chiếu ngày 2026-12-23:

- [Cloudflare Pages advanced mode](https://developers.cloudflare.com/pages/functions/advanced-mode/).
- [Wrangler Pages commands](https://developers.cloudflare.com/workers/wrangler/commands/pages/).
- [Pages configuration](https://developers.cloudflare.com/pages/functions/wrangler-configuration/).
- [Quick Tunnels và giới hạn](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).
- [Named Tunnel](https://developers.cloudflare.com/tunnel/get-started/).
- [Pages limits](https://developers.cloudflare.com/pages/platform/limits/).
- [GitHub hosted runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners).
- [Tauri GitHub build/signing](https://v2.tauri.app/distribute/pipelines/github/).

Xem [bàn giao DEPLOY-01](handoffs/DEPLOY-01-codex.md) về kết quả kiểm chứng cụ thể. Chưa deploy tài khoản Cloudflare, chưa mở Tunnel public, chưa build trên GitHub runners hoặc smoke installer Windows trong phiên cấu hình này.
