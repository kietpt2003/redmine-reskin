# WORKER-01 — Bàn giao backend Cloudflare Worker

Thời gian UTC: 2026-12-23T16:11:44+00:00.

Owner: Codex, chủ dự án trực tiếp yêu cầu web kết nối Redmine không cần server local/Tunnel/domain.
Branch/worktree/base: task/WORKER-01-serverless / .worktrees/cloudflare-worker /25ca4d0.
Reviewer: chưa có reviewer độc lập; REVIEW sau kiểm chứng local/fixture. Chủ dự án đã yêu cầu commit/push để review và merge; chưa deploy public.

## Thay đổi và hợp đồng

`apps/worker/src/` port các API web hiện có sang TypeScript: Auth, Calendar, issue detail/editor/update/complete, log time và project explorer. Types dùng trực tiếp packages/contracts sinh từ Rust, không sửa frontend/contract/native.

`Redmine` dùng tough-cookie jar riêng cho từng session, parse5 cho HTML form/profile/API key, redirect đúng origin Redmine, giới hạn body/network/subrequests. API key lấy từ `/my/api_key` qua phiên đúng tài khoản, không trả cho browser. Login verifies `/my/account`; không coi302 là đã login. Không lưu password. GET401 do keyreset refresh một lần, writes không tự retry. Editor/complete giữ CSRF và lockversion, workflow IDs từ form, chỉ ghi field thay đổi. 403/409/422 giữ session, saved-but-read-failed tách riêng.

`RedmineSessionObject` giữ cookie/API key ở SQLite-backed Durable Object private theo UUID (8h fixed TTL, alarm/logout/expiry). Requests cùng session tuần tự, users độc lập; throttle object riêng theo IP/IPv6/64 có giới hạn10attempt/minute. Không còn RAM-only như Axum; nền tảng/PITR retention được nêu trong decision/docs.

`wrangler.worker.json`: backend redmine-reskin-api, workers.dev/preview tắt, migration v1 new_sqlite_classes, PUBLIC_ORIGIN canonical Pages. `wrangler.json` Pages có REDMINE_BACKEND service binding. Pages advanced Worker ưu tiên binding, ghi đè forwarded client IP bằng địa chỉ edge để giữ login throttle, không cần GATEWAY_ORIGIN/proxysecret; đường Tunnel cũ chỉ fallback khi không có binding.

Scripts Worker check/build(dry-run)/dev/deploy và deploy:cloudflare deploy backend trước Pages. CLI local config chỉ cần project/branch/publicorigin. GitHub manual deployment đổi sang backend→Pages, token có Workers Scripts Edit + Pages Edit. Desktop workflow giữ build native và thêm Worker validation. Không thay binary/commands/capabilities Rust hoặc app web.

## Bằng chứng

| Kiểm tra                     | Môi trường/lệnh                                                                    | Kết quả                                                                                                                                                                                                             |
| ---------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Static types                 | npm run worker:check + web build typecheck                                         | PASS                                                                                                                                                                                                                |
| Worker fixtures              | npm run test:worker                                                                | 14/14 PASS: login CSRF/cookie/profile/errors, key refresh/isolation, month pagination, editor/lock/field permission, completion, log time no retry, explorer filters, session restore/logout/expiry/throttle/origin |
| Deploy regression            | npm run test:deploy                                                                | 12/12 PASS, gồm Pages service binding không có Tunnel config                                                                                                                                                        |
| Real Worker runtime + SQLite | npm run test:worker:runtime                                                        | PASS: Pages8790 → private Worker8791 → SQLite Durable Object → Redmine HTTP fixture; auth rotation, cookie/CSRF, hai tài khoản, restart Worker vẫn giữ phiên, logout, Calendar/editor/complete/log time/explorer    |
| Actual Chrome UI + runtime   | WORKER_BROWSER_SMOKE=1 npm run test:worker:runtime                                 | PASS: đăng nhập và Calendar qua Pages/Worker/SQLite thật trong local workerd, không chạy Rust gateway/Tunnel                                                                                                        |
| Bundle                       | npm run worker:build                                                               | PASS Wrangler dry-run, 611.81KiB uncompressed/141.30KiB gzip, config final; không publish                                                                                                                           |
| Style/regression             | npm run check:worker, npm run check:deploy, npm run check:format, git diff --check | PASS                                                                                                                                                                                                                |
| Workflow semantics           | actionlint1.7.12 cho hai workflow, shellcheck integration tắt do chưa cài          | PASS                                                                                                                                                                                                                |
| Scope                        | git diff --exit-code -- crates apps/desktop apps/web/src packages/contracts        | PASS: không sửa mã desktop/Rust/frontend/contract                                                                                                                                                                   |
| Dependencies                 | npm install/audit sau chọn parse5+tough-cookie                                     | npm ci PASS:83packages cài lại, audit84packages,0 vulnerabilities                                                                                                                                                   |

## Hướng dẫn vận hành

[Cloudflare Worker](../CLOUDFLARE-WORKER.md) có các bước duy nhất cần làm: đăng nhập đúng account, worker:deploy để tạo backend/SQLite class, deploy:pages để gắn service, mở URL canonical Pages và đăng nhập. deploy:cloudflare chạy lần lượt cả hai. Không cần domain/Tunnel/GATEWAY_ORIGIN. Backend phải tồn tại cùng account trước khi Pages Git build có binding.

Không tự thao tác trên dashboard hoặc deploy trong phiên này; theo yêu cầu trước đó chủ dự án tự thực hiện các thao tác tài khoản. Với main/worktree gốc, không checkout/stash/reset/stage/commit hoặc copy đè các file của luồng khác. Nhánh này từ25ca4d0 đã có Calendar/Dự án của main.

## Giới hạn cần reviewer/live kiểm tra

Chưa deploy Worker/SQLite migration vào account Cloudflare thật; chưa kiểm chứng login/REST/API key/HTML workflow trên Redmine công ty từ datacenter Cloudflare. Cloudflare WAF/network/Free quotas hoặc HTML plugin có thể ảnh hưởng; không đánh dấu live DONE chỉ từ fixture. Quota Worker/router và Durable Object khác nhau, xem docs; không tự bật Paid. Các test runtime chỉ dùng fake credentials/Redmine fixture, không ghi production.

Sau tích hợp/review, người vận hành tự deploy backend trước Pages. Phiên gateway cũ không chuyển sang Worker, cần đăng nhập lại. Kiểm tra login/logout, permissions và chỉ thử mutation bằng môi trường/issue test được phép. Chứng chỉ và app desktop không bị thay đổi; chưa smoke lại installer vì không đổi code native.

Kiểm tra cuối: main ở25ca4d0 vẫn sạch, không có ghi file/source hoặc Git checkout ở worktree gốc. 4 tài liệu Worker đã kiểm tra links/npm scripts và12 shell snippets parse bằng zsh; docs validator và diff whitespace PASS. Source cấu hình/implementation được chủ dự án yêu cầu commit và push trên nhánh WORKER-01 để review; không tự merge main hoặc thao tác dashboard Cloudflare.

## Yêu cầu commit/push và tạo Worker

Chủ dự án yêu cầu commit, push nhánh và hướng dẫn tạo Worker sau khi implementation đã kiểm chứng. Commit bao gồm code, config, tests và tài liệu WORKER-01; các file env/state/log local vẫn ignore. Hướng dẫn bổ sung đường dashboard GitHub: Worker redmine-reskin-api, branch WORKER-01 trước merge/main sau merge, build worker:check, deploy --config wrangler.worker.json, preview builds tắt. Main và worktree khác giữ nguyên; trạng thái task vẫn REVIEW, chưa xác nhận live.
