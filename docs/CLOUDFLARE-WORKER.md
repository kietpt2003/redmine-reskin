# Chạy web bằng Cloudflare Pages + Worker, không cần server local/Tunnel

Cấu hình WORKER-01 chuyển API web sang Cloudflare Worker. Giao diện vẫn ở `https://redmine-reskin.pages.dev`; backend chạy trong Cloudflare, không cần mở máy local, không cần Quick/Named Tunnel và không cần domain riêng.

```text
Browser → redmine-reskin.pages.dev
             ├─ UI: Cloudflare Pages
             └─ /api/* → service binding REDMINE_BACKEND → Worker redmine-reskin-api
                              └─ phiên riêng: SQLite Durable Objects → Redmine công ty

Desktop → Rust/Tauri → Redmine (giữ luồng hiện có)
```

Đây là hướng thay thế backend qua Tunnel trước đó. `GATEWAY_ORIGIN`, `GATEWAY_PROXY_SECRET` và `TUNNEL_TOKEN` không cần cho luồng Worker.

## 1. Chuẩn bị source

Cấu hình đang ở branch `task/WORKER-01-serverless`, worktree riêng từ commit `25ca4d0`:

```sh
cd /Volumes/KINGSTON/SOURCE/redmine-reskin/.worktrees/cloudflare-worker
npm ci
```

Cần Node >=22.19.0 và npm >=10. Deploy Worker/Pages không cần cài hoặc chạy Rust. Rust chỉ còn cần nếu phát triển bản local cũ, sinh contract hoặc build desktop.

Sau khi review/merge vào `main`, dùng thư mục dự án bình thường. Không push/đổi worktree của cộng tác viên khi họ đang làm việc. Nhánh được commit/push theo yêu cầu chủ dự án để review và merge; các thao tác deploy Cloudflare do người vận hành tự thực hiện.

## 2. Cấu hình tối thiểu

Chỉ tạo file nếu chưa có `.env.cloudflare.local`:

```sh
cp deploy/cloudflare.env.example .env.cloudflare.local
```

Điền/chỉnh các giá trị sau; nếu file đã có, giữ credential đăng nhập CLI cần thiết và cập nhật các dòng này:

```dotenv
CF_PAGES_PROJECT=redmine-reskin
CF_PAGES_BRANCH=main
PUBLIC_ORIGIN=https://redmine-reskin.pages.dev
```

Không thêm dấu `/` cuối `PUBLIC_ORIGIN`. Đây phải là đúng URL mà bạn mở ở trình duyệt, không dùng URL deployment dạng `<hash>.redmine-reskin.pages.dev`.

`wrangler.worker.json` đã có giá trị mặc định `PUBLIC_ORIGIN=https://redmine-reskin.pages.dev`. Lệnh deploy ưu tiên giá trị `PUBLIC_ORIGIN` từ environment/file local nếu bạn dùng hostname khác. Tên backend Worker là `redmine-reskin-api`; phải trùng tên service trong `wrangler.json` của Pages.

## 3. Đăng nhập Cloudflare

Bạn tự chạy:

```sh
npm run cloudflare:login
npm run cloudflare:whoami
```

Chọn đúng account đang sở hữu Pages project `redmine-reskin`.

Nếu dùng API token thay OAuth login, token cần tối thiểu quyền trên account đó:

- **Cloudflare Pages → Edit** để deploy giao diện.
- **Workers Scripts → Edit** để deploy backend và migration Durable Objects.

Đặt `CLOUDFLARE_ACCOUNT_ID`/`CLOUDFLARE_API_TOKEN` ở environment hoặc file local ignored, không commit chúng.

## 4. Deploy backend Worker trước

```sh
npm run worker:deploy
```

Lệnh chạy typecheck, sau đó Wrangler deploy `wrangler.worker.json` và tạo SQLite-backed Durable Object class `RedmineSessionObject` qua migration `v1`. Không phải tự tạo KV/D1 hoặc tự chép cookie/API key Redmine vào Cloudflare.

Trên dashboard **Workers & Pages**, bạn sẽ thấy Worker **redmine-reskin-api**. Trong Worker → Settings → Variables and Secrets, `PUBLIC_ORIGIN` phải là:

```text
https://redmine-reskin.pages.dev
```

Backend tắt `workers.dev` và preview URLs vì chỉ nhận request qua service binding từ Pages. Bạn không cần lấy một URL backend để điền `GATEWAY_ORIGIN`.

**Quan trọng:** deploy Worker thành công trước khi redeploy Pages. Nếu service chưa tồn tại, Cloudflare không thể tạo binding.

### Tạo Worker từ dashboard bằng GitHub

Có thể làm trước khi merge để Pages không build với một service chưa tồn tại:

1. Mở **Workers & Pages → Create application → Continue with GitHub**; ở bước này chọn luồng **Worker**.
2. Chọn repository `kietpt2003/redmine-reskin`.
3. Cấu hình:

| Trường                        | Giá trị                                           |
| ----------------------------- | ------------------------------------------------- |
| Project/Worker name           | redmine-reskin-api                                |
| Production branch trước merge | task/WORKER-01-serverless                         |
| Build command                 | npm run worker:check                              |
| Deploy command                | npx wrangler deploy --config wrangler.worker.json |
| Root directory / Path         | /                                                 |
| Build variable NODE_VERSION   | 22.19.0                                           |

4. Tắt **Enable Preview builds** cho lần thiết lập đầu; backend dùng Durable Objects/migration và đã tắt preview URLs.
5. Giữ API token tạo tự động bởi Cloudflare Builds, hoặc dùng token có quyền Workers Scripts Edit đúng account. Bấm **Deploy**.
6. Wrangler đọc `wrangler.worker.json`, bundle code và tạo SQLite Durable Object class/binding theo migration; không tự tạo KV/D1 thủ công.
7. Sau khi merge PR vào main, vào **Worker redmine-reskin-api → Settings → Build**, đổi production branch thành **main** cho các lần cập nhật tiếp theo.

`PUBLIC_ORIGIN` runtime đã nằm trong config là `https://redmine-reskin.pages.dev`. Không cần nhập mật khẩu/API key Redmine hoặc GATEWAY_ORIGIN vào dashboard. Worker không có URL public để mở trực tiếp; giao diện vẫn truy cập qua Pages.

## 5. Deploy/redeploy Pages

```sh
npm run deploy:pages
```

`wrangler.json` đã khai báo service binding:

```json
{
  "services": [{ "binding": "REDMINE_BACKEND", "service": "redmine-reskin-api" }]
}
```

Nếu đang dùng Pages Git integration, review/merge/push source mới để Pages build lại với:

| Cấu hình Pages         | Giá trị                         |
| ---------------------- | ------------------------------- |
| Production branch      | main                            |
| Build command          | npm run build:pages             |
| Build output directory | apps/web/dist                   |
| NODE_VERSION           | 22.19.0 hoặc bản Node22 mới hơn |

Backend vẫn cần deploy bằng lệnh ở bước4 hoặc workflow trước lần Pages build sử dụng binding mới. Push frontend lên Pages không tự deploy file backend.

Để kiểm tra bằng dashboard: mở **Workers & Pages → redmine-reskin → Settings → Bindings**. Service binding phải có tên **REDMINE_BACKEND**, trỏ tới **redmine-reskin-api / production**. Nếu dùng Wrangler, cấu hình này được quản lý từ `wrangler.json`; không cần tạo thêm một binding khác với tên khác. Thay binding trên dashboard thì redeploy Pages để có hiệu lực.

Các biến cũ `GATEWAY_ORIGIN`/`GATEWAY_PROXY_SECRET` trên Pages có thể xóa sau khi chuyển xong. Worker proxy ưu tiên service binding, không dùng các biến Tunnel trong luồng này.

## 6. Deploy cả hai bằng một lệnh

Sau khi đã đăng nhập và có Pages project:

```sh
npm run deploy:cloudflare
```

Lệnh lần lượt deploy backend Worker rồi build/deploy Pages. Nếu backend thất bại thì dừng, không deploy Pages với service chưa sẵn sàng.

Đây là lệnh publish thật, do người vận hành tự chạy sau khi review source. Cài dependency, build hoặc test không tự deploy.

## 7. Kiểm tra sau deploy

```sh
curl https://redmine-reskin.pages.dev/api/health
```

Kết quả phải có:

```json
{ "status": "ok", "version": "0.1.0", "runtime": "cloudflare-worker" }
```

`version` lấy từ package.json hiện tại. Tiếp theo mở trang và đăng nhập bằng tài khoản Redmine của bạn. Kiểm tra Calendar, Dự án, quyền editor, logout/reload. Thử ghi issue/log time chỉ trên issue/tài khoản test bạn được phép dùng.

Không cần chạy `npm run serve:cloudflare` hoặc `npm run tunnel:quick`. Sau deploy, máy bạn tắt đi thì web vẫn do Cloudflare xử lý, trong phạm vi quota/dịch vụ Cloudflare và khả năng truy cập Redmine.

Nếu health200 nhưng login lỗi, đọc lỗi JSON ở request `/api/auth/login`; health không tự xác nhận credentials, REST permissions hoặc Redmine cho phép truy cập từ Cloudflare.

## 8. Deploy bằng GitHub Actions

Workflow **Deploy Cloudflare Pages** đã đổi sang thứ tự Worker → Pages, chỉ chạy manual.

Trong GitHub Environment `cloudflare-pages`:

| Loại     | Tên                   | Giá trị                                        |
| -------- | --------------------- | ---------------------------------------------- |
| Secret   | CLOUDFLARE_ACCOUNT_ID | Account đang có Pages                          |
| Secret   | CLOUDFLARE_API_TOKEN  | Token có cả Pages Edit và Workers Scripts Edit |
| Variable | CF_PAGES_PROJECT      | redmine-reskin                                 |
| Variable | CF_PAGES_BRANCH       | main                                           |
| Variable | PUBLIC_ORIGIN         | https://redmine-reskin.pages.dev               |

Không cần `GATEWAY_ORIGIN`, `GATEWAY_PROXY_SECRET` hoặc `TUNNEL_TOKEN` trong workflow mới. Khi workflow đã có trên default branch, chọn **Actions → Deploy Cloudflare Pages → Run workflow** ở ref chứa cấu hình mới.

Backend upload trước; Pages upload sau. Các job test chạy Redmine giả lập, không chứa credential công ty.

## 9. Các tính năng đã chuyển

| API           | Hành vi                                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------- |
| Auth          | Login form/CSRF/cookie, xác minh my/account, profile, logout/expiry, giới hạn login10 lần/phút theo IP hoặc IPv6/64 |
| Calendar      | Time log của tài khoản theo tháng, phân trang, giới hạn user/ngày                                                   |
| Issue         | Chi tiết, editor workflow, kiểm tra lock_version, chỉ gửi field thay đổi                                            |
| Bulk complete | Chọn Done/Resolved từ workflow, progress100%, bỏ qua issue đã hoàn tất                                              |
| Log time      | Hoạt động theo project, validation, POST API không tự retry                                                         |
| Dự án         | Phân trang projects/issues, chỉ của tôi, ngày tạo, inactive, descendants và favorite project IDs                    |

Frontend/contract TypeScript và luồng desktop Rust giữ nguyên. Worker dùng bản port TypeScript tương ứng cho web; không chạy binary Rust trong Workers.

## 10. Phiên, dữ liệu và giới hạn free

Mật khẩu chỉ dùng trong request login, không lưu vào Durable Object. Cookie/API key upstream ở storage private của từng session, không trả về JavaScript. Browser chỉ nhận opaque session cookie HttpOnly/SameSite/secure khi HTTPS. Phiên có hạn tối đa8 giờ, xóa khi logout hoặc phát hiện hết phiên; alarm dọn dữ liệu hết hạn. Phiên có thể khôi phục sau khi Worker process khởi động lại. Các phiên của gateway cũ không tự chuyển sang Worker, cần đăng nhập lại.

Đây là thay đổi từ RAM của gateway cũ sang Durable Object storage. Dữ liệu/backup hạ tầng do Cloudflare quản lý; TTL ứng dụng không phải cam kết xóa mọi bản PITR trong hạ tầng. Không lưu password hoặc account API key dùng chung cho mọi người.

SQLite-backed Durable Objects dùng được trên Workers Free. Lớp Worker/router có quota riêng (hiện100.000 request/ngày,10ms CPU và50 subrequest/request); phần gọi/parsing Redmine chạy trong Durable Object, có giới hạn CPU/duration/storage riêng (CPU mặc định30giây). Không có bước tự bật Paid trong script. Backend giới hạn40 fetch Redmine trong một request, báo thu hẹp bộ lọc thay vì trả thiếu dữ liệu. Cần kiểm tra metrics/quota thật; local pass không phải cam kết mọi tải dữ liệu đều vừa Free. [Giới hạn Durable Objects](https://developers.cloudflare.com/durable-objects/platform/limits/).

## 11. Phát triển và kiểm thử local

Terminal A — giả lập backend Worker bằng Wrangler:

```sh
npm run worker:dev
```

Terminal B — Pages local có service binding:

```sh
npm run dev:pages
```

Mở **http://127.0.0.1:8790**. Worker backend local ở8791; không dùng port5173/8787 của phiên dev Rust cũ.

Kiểm tra không publish:

```sh
npm run check:worker
npm run check:deploy
npm run worker:build
npm run test:worker:runtime
```

`worker:build` là Wrangler dry-run. Test runtime dùng Redmine giả lập và SQLite state test riêng, sau đó dọn process/state. Chạy thêm Chrome UI thật trên fixture nếu máy có Chrome:

```sh
WORKER_BROWSER_SMOKE=1 npm run test:worker:runtime
```

Xem command deploy mà không thực hiện:

```sh
node scripts/worker.mjs deploy --dry-run
```

## 12. Lỗi thường gặp

| Lỗi                                    | Kiểm tra                                                                                                   |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Pages còn báo thiếu GATEWAY_ORIGIN     | Đang chạy build cũ hoặc thiếu binding REDMINE_BACKEND. Deploy backend, redeploy Pages và kiểm tra binding. |
| Worker deploy báo quyền/token          | Token cũ chỉ có Pages Edit; cần thêm Workers Scripts Edit và đúng account.                                 |
| API INVALID_ORIGIN                     | PUBLIC_ORIGIN ở backend phải khớp canonical URL Pages, không có dấu / cuối.                                |
| API403 REST access                     | Login HTML có thể thành công nhưng tài khoản chưa có REST API key hợp lệ; kiểm tra quyền trên Redmine gốc. |
| API quá nhiều dữ liệu/thời gian        | Thu hẹp ngày tạo/favorite project filter; không tự retry mutation.                                         |
| Header cookie/profile sau chuyển bị401 | Phiên gateway/Tunnel cũ không tồn tại trong Worker; đăng nhập lại.                                         |
| Pages Git build không tìm thấy service | Worker redmine-reskin-api phải được deploy vào cùng account trước.                                         |

Nguồn: [Pages service binding](https://developers.cloudflare.com/pages/functions/bindings/#service-bindings), [Durable Objects Free](https://developers.cloudflare.com/durable-objects/platform/pricing/), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [SQLite storage](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/).

Bằng chứng và giới hạn live: [WORKER-01 handoff](handoffs/WORKER-01-codex.md).
