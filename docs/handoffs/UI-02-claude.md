# UI-02 — Bàn giao Claude Code

Thời gian UTC: 2026-12-24T01:43:50Z
Branch/worktree/base/head: task/UI-02-intro-i18n / .worktrees/ui-intro-i18n / 02e11f0 / chưa commit
Reviewer: chưa có

## Kết quả và file

- **Version** (`scripts/app-version.mjs`): lúc build lấy version cao nhất trong subject dạng `[x.y.z][branch]` và 7 ký tự SHA của HEAD. Không có đủ lịch sử Git thì dùng version trong package.json. CI checkout với fetch-depth: 0; build trên Cloudflare tự tải thêm lịch sử. Manifests nâng lên 0.1.4 cho đợt commit tiếp theo. Dev server đọc version khi khởi động, nên cần chạy lại sau khi commit.
- **Contributor** (`scripts/sync-contributors.mjs`): `npm run contributors` lưu tên và avatar vào `apps/web/src/intro/contributors.json` và `apps/web/public/contributors/`. `build:web` tự đồng bộ; lỗi mạng thì dùng bản đã lưu. Bỏ qua bot. Trình duyệt không gọi GitHub, CSP giữ nguyên.
- **Intro** (`apps/web/src/intro/`): trên web và desktop, 7 giây, một lần mỗi tab hoặc mỗi lần mở app (sessionStorage), bỏ qua bằng nút hoặc Escape. Phiên đăng nhập được kiểm tra ngầm trong lúc intro chạy.
- **Song ngữ** (`apps/web/src/i18n/`): mặc định English (chủ dự án yêu cầu), lựa chọn lưu ở localStorage. Thêm câu mới vào cả `vi.ts` và `en.ts`; TypeScript báo lỗi nếu thiếu. Thông báo cố định từ Rust/Worker vẫn là tiếng Việt và được dịch ở UI qua `serverMessages.ts`; `tests/deployment/i18n.test.mjs` báo lỗi nếu thiếu bản dịch.
- **Nền động** (`apps/web/src/Brand.tsx`, `styles.css`): CSS/SVG, dùng chung cho đăng nhập và intro.

## Bằng chứng

| Kiểm tra | Lệnh / môi trường | Kết quả |
| --- | --- | --- |
| Trình duyệt, API giả lập | npx playwright test, Chrome | 38/38 PASS |
| Deploy, version, bản dịch | npm run check:deploy | 16/16 PASS |
| Rust, contracts | cargo test; npm run check:contracts | 30/30 PASS; khớp |
| Worker, Pages runtime | npm run check:worker; npm run test:pages, Node 23.10 | 14/14 PASS; runtime smoke PASS |
| Bản build dưới CSP của Pages | Chrome, apps/web/dist | Avatar và chuyển động hiển thị, không có lỗi console |

## Giới hạn và bước tiếp theo

- Chưa build/chạy lại app desktop, chưa deploy và chưa đăng nhập Redmine thật.
- Dữ liệu và thông báo do Redmine trả về giữ ngôn ngữ của Redmine.
- productName của desktop vẫn là "Estuary Redmine" để không đổi tên file cài đặt; chỉ đổi tiêu đề cửa sổ.
- Cần review độc lập trước khi chuyển DONE.
