# WORKER-01 — API serverless cho web

Owner: Codex; chủ dự án trực tiếp yêu cầu chuyển sang Cloudflare Worker để không cần local backend/Tunnel/domain.
Branch/worktree/base: task/WORKER-01-serverless / .worktrees/cloudflare-worker /25ca4d0.
Reviewer: chưa có reviewer độc lập; giữ REVIEW khi bàn giao.

## Phạm vi

apps/worker/, Wrangler backend và Pages binding, deploy/scripts/manifests/lock, workflow deploy/validation, tests/worker, deployment regression và docs/checklist trong worktree riêng. Không sửa apps/web/src, packages/contracts, crates hoặc desktop Rust. Chủ dự án đã yêu cầu commit/push nhánh để review và merge. Không deploy public hoặc ghi Redmine thật; chủ dự án tự thao tác deploy theo hướng dẫn.

## Đạt khi

Web có API Auth/Calendar/issue editor/update/complete/log time/projects tương ứng contract hiện tại trên Worker. Credentials giữ private server-side, session8h cách ly user và khôi phục qua SQLite Durable Objects, CSRF/origin/lock/permission giữ nguyên. Không cần GATEWAY_ORIGIN hoặc proxy secret. Pages dùng service binding cùng account, backend không mở workers.dev.

## Quyết định và kiểm chứng

Đây là ngoại lệ TypeScript backend edge theo yêu cầu chủ dự án, desktop vẫn dùng Rust; [decision](../decisions/WORKER-01.md). Typecheck, fixtures, session/throttle/TTL, thực thi Wrangler + SQLite, Chrome UI fixture, bundle dry-run và CI lint. Phân biệt fixture/local và Cloudflare/Redmine live.

## Bàn giao

[Hướng dẫn Worker](../CLOUDFLARE-WORKER.md), [handoff](../handoffs/WORKER-01-codex.md).
