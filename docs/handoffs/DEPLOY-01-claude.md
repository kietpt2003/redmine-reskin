# DEPLOY-01 — Bàn giao gộp main và sửa đường API qua Tunnel

Thời gian UTC: 2026-12-23T15:22:03Z.

Owner: Claude Code, chủ dự án giao trực tiếp qua hội thoại. Tiếp nối [bàn giao của Codex](DEPLOY-01-codex.md).
Branch: `task/DEPLOY-01-cloudflare-github` tại workspace gốc, gộp `origin/main` (`951b1d7`) vào `7f9a445`.
Reviewer: chưa có reviewer độc lập; REVIEW.

## Thay đổi

- Gộp main; xung đột ở README.md và PROJECT-CHECKLIST.md giữ nội dung cả hai bên, thêm dòng PROJ-01.
- `deploy/cloudflare/worker.mjs`: chờ 100 giây; gửi IP thật kèm mã bí mật khi đăng nhập.
- `crates/redmine-client/src/projects.rs`: explorer dừng cứng ở 80 giây tính tổng.
- `crates/web-gateway/`: đọc `GATEWAY_PROXY_SECRET`, tính giới hạn đăng nhập theo IP thật khi mã khớp.
- `scripts/cloudflare.mjs`, env mẫu, workflow Pages: thêm và kiểm tra `GATEWAY_PROXY_SECRET`.
- Hướng dẫn Cloudflare: thêm cách tạo mã, bỏ đường dẫn worktree đã xóa.

Lý do nằm ở [quyết định DEPLOY-01](../decisions/DEPLOY-01.md).

## Bằng chứng

| Kiểm tra | Kết quả |
| --- | --- |
| `cargo test --workspace` | 30 PASS (18 client, 12 gateway) |
| `cargo clippy ... -D warnings`, contracts, format, docs | PASS |
| `npm run check:deploy` | 10 PASS |
| `npm run test:pages` (Wrangler/workerd local) | PASS |
| `npm test` (Chrome, dữ liệu giả lập) | 27 PASS |
| Worker nối gateway Rust chạy local, đăng nhập với body hỏng | IP thứ nhất bị chặn ở lần 11, IP thứ hai vẫn được; header giả bị tính chung theo kết nối |

## Giới hạn

Tất cả chạy bằng dữ liệu giả lập, chưa deploy Cloudflare thật, chưa mở Tunnel và chưa đọc Redmine thật. Người vận hành phải tạo `GATEWAY_PROXY_SECRET` trong `.env.cloudflare.local` và GitHub Environment `cloudflare-pages` trước lần deploy đầu.
