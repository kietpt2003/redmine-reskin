# DEPLOY-01 — Deploy Pages cùng origin qua Tunnel

Ngày: 2026-12-23. Phạm vi được chủ dự án giao trực tiếp; phát triển ở worktree/branch riêng từ f5e4b97, không nhập WIP của Claude.

UI giữ fetch `/api` và desktop giữ Tauri IPC. Build riêng cho Pages thêm advanced-mode `_worker.js`, `_routes.json` chỉ include /api và /api/*, cùng static security headers. Không sửa UI/transport, Rust gateway hoặc Tauri command/capability đang được Claude xử lý. Pages không host native Axum process; gateway chạy ngoài Pages và dùng Quick hoặc named Tunnel.

Worker nhận PUBLIC_ORIGIN/GATEWAY_ORIGIN qua Pages runtime secrets; origin cố định tránh chia sẻ nhầm phiên sang preview hostname. Chỉ chuyển Accept, Content-Type, Cookie và Origin; không synthesize Origin hoặc forward Authorization/Host tùy ý. Không cache API, không theo redirect, không retry writes; giữ Set-Cookie và lỗi JSON nghiệp vụ, đổi tunnel HTML/offline thành lỗi JSON rõ. Config production chỉ nhận HTTPS origin không path/credential/query; HTTP loopback chỉ ở local preview.

Scripts Cloudflare tự đọc .env.cloudflare.local, mặc định gateway127.0.0.1:8788 và Pages local127.0.0.1:8790, độc lập dev5173/8787. .wrangler/.cloudflare/.dev.vars*/env bị ignore. Named Tunnel token chỉ dùng env, không đặt vào args. PUBLIC_ORIGIN của gateway phải trùng canonical Pages host; quick URL đổi thì configure/redeploy Pages nhưng không cần đổi origin gateway.

Wrangler4.177.0 yêu cầu Node>=22.19.0, vì vậy chỉ nhánh này cập nhật engine và lock. GitHub Actions pin action SHAs; chỉ contents:read và upload artifact, không release. Builds dựa vào pinned Rust toolchain; macOS ad-hoc signing qua config merge riêng trong deploy/, Windows unsigned. Artifact ghi checksum/commit/build ID/target/profile. Deploy Pages là manual qua environment cloudflare-pages.

Hướng dẫn [Cloudflare và GitHub](../CLOUDFLARE-VA-GITHUB.md) có nguồn tham khảo cập nhật và giới hạn free. Sau khi Claude hoàn tất, tích hợp thay đổi deployment theo scope; không thay toàn bộ package.json/checklist/README bằng bản từ base cũ.
