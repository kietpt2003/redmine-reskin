# DEPLOY-01 — Bàn giao cấu hình Cloudflare/GitHub

Thời gian UTC: 2026-12-23T14:46:25+00:00.

Owner: Codex, chủ dự án trực tiếp giao qua hội thoại và yêu cầu bảo vệ luồng Claude.
Branch/worktree/base: `task/DEPLOY-01-cloudflare-github` / `.worktrees/cloudflare-release` / `f5e4b97`.
Reviewer: chưa có reviewer độc lập; REVIEW, chưa DONE CI-01/WEB-01/REL-01.
Commit trạng thái: thay đổi cấu hình chưa commit/push; không có deploy, Tunnel public hoặc GitHub run từ phiên này.

## Thay đổi

- `wrangler.json`, `deploy/cloudflare/worker.mjs`, `scripts/prepare-pages.mjs`: build Pages advanced Worker cho /api cùng origin; giữ cookies/origin, no-store, không follow redirect/retry, JSON errors khi tunnel lỗi. Static headers cùng chính sách gateway hiện có.
- `scripts/cloudflare.mjs`, `deploy/cloudflare.env.example`, npm scripts: login/account/project/configure/build/deploy Pages, local Pages preview, gateway riêng8788, Quick Tunnel/named Tunnel. Local .env ignored; tokens không nằm trong args/dry-run; gateway dùng cache riêng .cloudflare/gateway-target. Chuyển tiếp SIGINT/SIGTERM để dừng tiến trình con.
- `.github/workflows/desktop-build.yml`: validate Ubuntu rồi matrix macOS arm64/Intel + Windows x64, debug mặc định/release thủ công, DMG/NSIS, action SHA pin, contents:read, không tạo Release. `deploy/tauri.ci.macos.json` chỉ dùng ad-hoc signing CI, không sửa Tauri config của app.
- `scripts/collect-desktop-artifacts.mjs`: thu installer cùng manifest version/build ID/commit/target/profile và SHA256SUMS; fail nếu không có installer dự kiến.
- `.github/workflows/cloudflare-pages.yml`: chỉ workflow_dispatch, dùng GitHub Environment secrets/vars; chưa kích hoạt từ xa.
- `tests/deployment/`, package.json/lock, .gitignore, tài liệu task/decision/architecture và [hướng dẫn đầy đủ](../CLOUDFLARE-VA-GITHUB.md).
- Wrangler pin4.177.0 yêu cầu nâng Node engine riêng nhánh này từ22.12 lên22.19.

## Bằng chứng

| Loại | Lệnh/môi trường | Kết quả |
| --- | --- | --- |
| Lockfile reproducibility | npm ci tại worktree riêng | PASS: 78 packages, không đổi dependency của worktree gốc |
| Fixture | npm run test:deploy / Node23.10.0 | 8/8 PASS: origin, credentials/cookies, redirect/no retry, lỗi quyền/tunnel, local mode, command plans và artifact/checksum |
| Typecheck/build | npm run build:pages | PASS: Vite UI + _worker.js/_routes.json/_headers |
| Worker runtime local | npm run test:pages; Wrangler4.177.0/workerd, Pages8790 + Node API fixture ephemeral | PASS: HTML, GET/POST API path/query/body/Origin/cookie, hai Set-Cookie, no-store, từ chối mutation thiếu Origin; dọn test processes sau sửa signal forwarding |
| Workflow static | actionlint1.7.12 cho cả hai workflow, shellcheck không cài nên tắt integration shellcheck | PASS; không phải GitHub runner execution |
| Style | npm run check:deploy; npm run check:format; git diff --check | PASS |
| Commands | Cloudflare CLI help và --dry-run project/configure/deploy/quick/serve | Command flags/config được đối chiếu; không gửi API/deploy thật |

## Bảo vệ worktree Claude và tích hợp

Mọi thao tác ghi file/source/dependency/build/log chỉ ở worktree deploy hoặc cache /tmp riêng. Không checkout/stash/reset/stage/commit hoặc sửa file trong worktree gốc. Git worktree add chỉ tạo ref và đăng ký worktree mới như chủ dự án yêu cầu.

Trong thời gian cấu hình, luồng gốc đã commit `feature/Weekly_Calendar` tới `d130501`, sau đó chuyển tới `feature/Project_Overview` / `e31a9ac` (merge Calendar); worktree gốc sạch khi kiểm tra cuối. Codex không thực hiện các thao tác đó. Điều này không thay đổi base của nhánh deploy. Không tự nhập các commit đó; UI/Rust của Claude không bị ảnh hưởng.

Khi tích hợp sau review: giữ version/app code/package scripts/permissions mới của Calendar; merge chỉ npm scripts/wrangler dependency/Node engine, các file deploy/workflow/test và tài liệu mới. Không copy đè toàn bộ package.json/lock/README/checklist từ base cũ. Coordinator cập nhật bảng tiến độ chung khi tích hợp; bảng của branch này là ghi nhận phạm vi được chủ dự án trực tiếp giao, không giữ chỗ file ở worktree Claude.

## Giới hạn và bước tiếp theo

Chưa có cloudflared trong PATH nên Quick/Named Tunnel chỉ đối chiếu flags với tài liệu và command plan, chưa chạy connector public. Chưa login/deploy vào Cloudflare account, chưa tạo Pages project hoặc lưu runtime config thật. Chưa dispatch/push workflow hoặc build installer bằng GitHub macOS/Windows runners; ad-hoc/unsigned chưa phải bản phân phối ký chính thức.

Người vận hành điền .env.cloudflare.local, setup Cloudflare account/project, chạy backend/Tunnel/configure/deploy theo hướng dẫn. GitHub cần review/commit/push nhánh; build desktop có push trigger cho chính nhánh deploy, manual dispatch cần workflow có ở default branch. Pages deploy cần GitHub Environment secrets/vars. Không claim live end-to-end/login/installer smoke chỉ từ local fixture/build.
