# DEPLOY-01 — Cloudflare Pages/Tunnel và GitHub desktop builds

Owner: Codex, chủ dự án trực tiếp yêu cầu nhánh mới và bảo vệ luồng Claude qua hội thoại.
Branch/worktree/base: task/DEPLOY-01-cloudflare-github / .worktrees/cloudflare-release / f5e4b97.
Reviewer: chưa có review độc lập; bàn giao ở REVIEW sau kiểm chứng local.

## Phạm vi

Chỉ ghi trong worktree mới: package.json/package-lock, .gitignore, scripts deploy/build artifacts, deploy/, wrangler.json, .github/workflows/, tests/deployment/, docs/checklist của nhánh. Không chuyển branch/stash/reset/commit hoặc sửa bất kỳ file nào ở worktree gốc feature/Weekly_Calendar. Không đưa Calendar/Claude WIP vào branch deploy. Không chạy deploy public, Tunnel public, GitHub dispatch hoặc push trong phiên cấu hình.

## Hành vi cần đạt

Commands riêng để build/upload Pages, quản lý runtime gateway config, chạy Rust release gateway port8788, Quick Tunnel free và remotely-managed named Tunnel. Pages Worker chỉ proxy /api cùng origin, bảo toàn cookie/origin/CSRF, không follow redirect hoặc retry mutation. CLI đọc file local ignored, không in token; local preview dùng port8790.

GitHub Actions build debug/release macOS arm64/Intel và Windows NSIS, upload artifact có version/build ID/commit/checksum, không tự publish Release. Workflow Pages deploy chỉ manual, secrets qua Environment. Tài liệu đủ setup/lệnh/giới hạn/free/runtime/branch integration.

## Kiểm chứng

Node fixtures kiểm tra proxy/config/commands/artifacts; build Pages, Wrangler/workerd local fixture smoke và actionlint. Không claim Cloudflare/GitHub/installer live đạt nếu mới static/local.

## Bàn giao

[DEPLOY-01-codex](../handoffs/DEPLOY-01-codex.md), [hướng dẫn](../CLOUDFLARE-VA-GITHUB.md).
