# Checklist dự án Redmine Reskin

Cập nhật: 2026-12-23. Coordinator tạm thời: Codex / phiên triển khai đăng nhập, theo yêu cầu thiết lập cơ bản của chủ dự án. Kênh điều phối hiện tại: hội thoại này. Chưa cấu hình remote Git hoặc reviewer độc lập; ghi rõ các giới hạn ở handoff.

## Điều phối

Chỉ coordinator cập nhật file này sau khởi tạo. `TODO → CLAIMED → IN_PROGRESS → REVIEW → DONE`; `BLOCKED` ghi blocker và điều kiện tiếp tục. Checkbox chỉ tick khi DONE, có review và bằng chứng. Owner trống nghĩa chưa nhận việc. Thời gian heartbeat dùng UTC ISO-8601. Đăng ký vào bảng này qua coordinator trước khi sửa.

| Task | Owner/session | Trạng thái | Branch/worktree | Phạm vi file được cấp | Heartbeat UTC | Blocker / review / evidence |
| --- | --- | --- | --- | --- | --- | --- |
| PROJ-03 | Claude Code, chủ dự án giao trực tiếp qua hội thoại 2026-12-30 | REVIEW | task/PROJ-02-month-slider / workspace gốc, base 371472e, trên thay đổi PROJ-02 chưa commit | apps/web/src/, apps/worker/src/, apps/desktop/src-tauri/, crates/, packages/contracts/, tests/browser/, tests/worker/, docs PROJ-03 | 2026-12-30T04:08:16Z | 45 Rust + 20 Worker + 16 deploy + 96 Chrome mock PASS. docs/handoffs/PROJ-03-claude.md; chưa đọc Redmine thật, chưa đo tải, chờ review độc lập. |
| PROJ-02 | Codex / phiên slider Projects 2026-12-29, chủ dự án giao trực tiếp qua hội thoại; điều phối trong phạm vi task | REVIEW | task/PROJ-02-month-slider / workspace gốc, base 371472e | apps/web/src/projects/, apps/web/src/i18n/{en,vi}.ts, tests/browser/projects.spec.ts, docs/tasks/PROJ-02.md, docs/handoffs/PROJ-02-codex.md và dòng này | 2026-12-29T08:33:30+00:00 | 13 Chrome mock tests, typecheck và build web PASS. docs/handoffs/PROJ-02-codex.md; chờ review độc lập và tích hợp, chưa DONE. |
| SCORE-01 | Codex / phiên đề xuất thuật toán 2026-12-25, chủ dự án giao trực tiếp qua hội thoại; điều phối trong phạm vi task này | REVIEW | task/SCORE-01-rule-based-issue-advisor / workspace gốc, base 371472e | docs/design/ISSUE-ADVISOR-ALGORITHM.md, docs/tasks/SCORE-01.md, docs/handoffs/SCORE-01-codex.md và dòng điều phối SCORE-01 | 2026-12-25T04:04:11Z | Đã viết thiết kế xác định không dùng AI; docs validator PASS. Handoff: docs/handoffs/SCORE-01-codex.md. Chưa triển khai hoặc đổi contract; chờ review, chưa DONE. |
| UI-02 | Claude Code, chủ dự án giao trực tiếp qua hội thoại | REVIEW | task/UI-02-intro-i18n / .worktrees/ui-intro-i18n, base 02e11f0 | apps/web/, scripts/, tests/browser/, tests/deployment/, version manifests/lockfiles, tiêu đề cửa sổ Tauri, CI fetch-depth, docs UI-02 | 2026-12-24T01:43:50Z | Tên công ty, version theo Git, nền động, intro contributor, Việt/Anh. 38 Chrome mock + 16 deploy + 30 Rust PASS. docs/handoffs/UI-02-claude.md; chưa review độc lập, chưa chạy lại desktop hoặc deploy. |
| WORKER-01 | Codex / chủ dự án giao chuyển sang Cloudflare Worker qua hội thoại | REVIEW | task/WORKER-01-serverless / .worktrees/cloudflare-worker, base25ca4d0 | apps/worker/, deploy Cloudflare, scripts/manifests/lock, CI, tests/worker, docs/checklist trong worktree riêng | 2026-12-23T16:15:30+00:00 | 14 Worker fixtures + 12 deploy regressions + Wrangler/SQLite restart/isolation/logout + Chrome UI PASS; typecheck/build dry-run/style/actionlint/docs/npm ci PASS. docs/handoffs/WORKER-01-codex.md; chưa deploy/login Redmine thật, main không bị sửa. Chủ dự án yêu cầu commit/push để PR vào main; hướng dẫn dashboard Worker đã bổ sung. |
| DEPLOY-01 | Codex / Cloudflare + GitHub, chủ dự án trực tiếp giao qua hội thoại | REVIEW | task/DEPLOY-01-cloudflare-github / .worktrees/cloudflare-release, base f5e4b97 | chỉ worktree riêng: package/lock, scripts deploy, deploy/, wrangler.json, .github/workflows/, tests/deployment/, docs và checklist của nhánh | 2026-12-23T14:46:25+00:00 | 8 Node fixtures + npm ci + build/typecheck/style/docs + Wrangler/workerd local smoke + actionlint PASS. docs/handoffs/DEPLOY-01-codex.md; chưa Cloudflare/GitHub live. Đã gộp main, sửa thời gian chờ và giới hạn đăng nhập qua Tunnel: docs/handoffs/DEPLOY-01-claude.md. |
| CAL-01 | Codex / phiên Calendar 2026-12-23, chủ dự án xác nhận qua hội thoại | REVIEW | task/CAL-01-calendar / /private/tmp/redmine-reskin-cal-01; bản bàn giao chưa commit tại feature/Weekly_Calendar | Calendar UI, crates/, web/desktop transport, contracts, tests, manifest và docs đã cấp | 2026-12-23T14:00:04+00:00 | 20 Rust fixtures + 15 Chrome mock PASS; build/typecheck/contracts/fmt/clippy/docs PASS. docs/handoffs/CAL-01-codex.md; chưa review độc lập hoặc live read/write. Bổ sung docs/HUONG-DAN-SU-DUNG.md theo yêu cầu chủ dự án; 14 npm scripts/34 shell snippets và docs validator PASS. |
| PROJ-01 | Claude Code, chủ dự án giao trực tiếp qua hội thoại | REVIEW | feature/Project_Overview / workspace gốc, base e31a9ac; đã merge main qua PR #2 | apps/web/src/, crates/, apps/desktop/src-tauri/, packages/contracts/, tests/browser/, docs PROJ-01 | 2026-12-23T15:22:03Z | 27 Rust fixtures + 27 Chrome mock PASS trước merge. docs/handoffs/PROJ-01-claude.md; chưa review độc lập hoặc đọc Redmine thật. |
| CFG-01 | Codex / phiên khởi tạo | DONE | workspace chưa có Git | tài liệu cấu hình + scripts/check_project_config.py + .gitignore | 2026-12-23T09:22:16Z | docs/handoffs/CFG-01-codex.md; cấu hình bootstrap, chưa có reviewer độc lập |
| OPS-01 | Codex / phiên triển khai đăng nhập | IN_PROGRESS | workspace gốc, một writer, chưa có Git | bảng điều phối và hướng dẫn | 2026-12-23T09:47:17Z | Đã nhận coordinator bootstrap/kênh hội thoại; remote Git và reviewer độc lập còn thiếu. |
| BRAND-01 | Codex / phiên cập nhật logo | REVIEW | workspace gốc, một writer, chưa có Git | apps/web/, icons Tauri, scripts/sync-brand.mjs, package.json, tests/browser/auth.spec.ts và tài liệu/checklist | 2026-12-23T10:24:39Z | Logo/cyan navy/SVG icons, favicon và native icons đã cập nhật; web build + 8 UI tests + format đạt. DMG build 20261223T102438Z. docs/handoffs/BRAND-01-codex.md; chưa review độc lập/Windows smoke. |
| FND-01 / API-01 / AUTH-01 / DESK-01 (phần nền tảng và đăng nhập) | Codex / phiên triển khai đăng nhập | REVIEW | workspace gốc, một writer, chưa có Git | Cargo/npm manifests và lockfiles, apps/, crates/, packages/contracts/, tests/, scripts/, .gitignore, README, docs/ và checklist | 2026-12-23T09:47:17Z | Code cơ bản, web + macOS app/DMG build 20261223T094717Z; 12 Rust tests + 8 UI tests PASS; lint/contract/format/docs đạt. docs/handoffs/AUTH-01-codex.md. Chờ live login, review độc lập và Windows smoke; chưa DONE toàn bộ các task cha. |

Ghi heartbeat thực khi nhận việc. Với bootstrap tài liệu CFG-01, self-review được ghi rõ; quy tắc reviewer độc lập áp dụng cho thay đổi chức năng tiếp theo.

## Nhận diện thương hiệu

- [ ] BRAND-01 — Dùng logo do chủ dự án cung cấp, đổi bảng màu cyan/xanh navy, icon giao diện, favicon và icon desktop; build lại web/DMG và kiểm tra hiển thị. Owner: Codex/coordinator hiện tại. Phụ thuộc: CFG-01. Trạng thái: REVIEW. Phạm vi được cấp: apps/web/, apps/desktop/src-tauri/icons/, scripts/ tạo asset, package.json/lockfile khi cần, tests/browser/auth.spec.ts, README và docs/handoff/checklist. Kết quả: web/DMG build 20261223T102438Z, 8 UI tests và format PASS; giữ nguyên file nguồn docs/logo/favicon.ico. Chờ review độc lập; bằng chứng docs/handoffs/BRAND-01-codex.md.

## 0. Cấu hình phối hợp

- [x] CFG-01 — Hai entrypoint, quy tắc chung, kiến trúc, checklist, mẫu task/handoff và validator. Bằng chứng: `docs/handoffs/CFG-01-codex.md`.
- [ ] OPS-01 — Chỉ định coordinator, kênh giao tiếp, remote Git, branch đích và người review. Owner: chưa giao. Phụ thuộc: CFG-01. Đạt khi người/agent thử nhận và bàn giao một task qua bảng điều phối thành công.

## 1. Khảo sát và nền tảng (có thể chạy song song)

- [ ] DISC-01 — Khảo sát Redmine chỉ đọc với phiên hợp lệ; inventory màn hình, module/plugin, quyền, workflow, API/HTML và feature matrix MVP/parity. Owner: Discovery. Phụ thuộc: OPS-01. Đạt khi có bằng chứng đã ẩn danh, các phần chưa truy cập được và phạm vi MVP rõ.
- [ ] FND-01 — Khởi tạo Git nếu cần, monorepo Rust/TypeScript/Tauri, pin toolchain, lockfiles, scripts và trang UI chạy được web/desktop. Owner: Foundation. Phụ thuộc: OPS-01. Đạt khi README có lệnh thực, web build và desktop dev smoke có bằng chứng; mọi shared manifest có owner.
- [ ] UX-01 — Design system, navigation, responsive, keyboard và prototype luồng chính. Owner: UX/UI. Phụ thuộc: OPS-01. Có thể làm khung trong khi DISC-01 đang chạy; chốt thiết kế sau discovery. Đạt khi có trạng thái empty/loading/error/permissions và màn hình web/desktop thống nhất.
- [ ] API-01 — Contract Rust/TypeScript, error taxonomy, pagination/filter, transport interface và fixtures ẩn danh. Owner: Rust/API. Phụ thuộc: OPS-01. Có thể soạn contract trước; chốt mapping sau DISC-01. Đạt khi có contract version, generate/check drift và reviewer từ UI.

## 2. Kết nối và luồng nghiệp vụ

- [ ] SCORE-01 — Đề xuất thuật toán xác định chấm điểm issue cá nhân, gợi ý sub-task/log time và mô tả nguyên lý bằng Markdown. Owner: Codex theo giao việc trực tiếp; reviewer: chưa chỉ định. Phụ thuộc: CFG-01. Trạng thái: REVIEW. Phạm vi: tài liệu thiết kế, task/handoff và dòng điều phối; checkout workspace gốc theo yêu cầu chủ dự án. Thiết kế: docs/design/ISSUE-ADVISOR-ALGORITHM.md; bằng chứng: docs/handoffs/SCORE-01-codex.md. Không bao gồm triển khai hoặc ghi dữ liệu Redmine.
- [ ] AUTH-01 — Port luồng xác thực hợp lệ từ nguồn tham khảo; session theo user, CSRF, storage, logout/expiry, origin allowlist và identity check. Owner: Rust/API. Phụ thuộc: DISC-01, FND-01, API-01. Đạt khi web và desktop có bằng chứng riêng cho connect/expire/logout; không lộ secret, không logout vì lỗi nghiệp vụ.
- [ ] DATA-01 — Rust Redmine client: projects/issues/detail/options, pagination, filter, cancel, timeout/cache theo user. Owner: Rust/API. Phụ thuộc: AUTH-01. Đạt khi fixture tests và live read được đối chiếu theo quyền, không hardcode ID.
- [ ] UI-01 — App shell, projects, issue list/search/filter/detail. Owner: TypeScript/UI. Phụ thuộc: FND-01, UX-01, API-01. Dùng fixture trước, tích hợp sau DATA-01. Đạt khi E2E routing/state đạt và live read kiểm chứng.
- [ ] WRITE-01 — Create/edit/subtask, custom fields/workflow, comment và attachments ở cả Rust lẫn UI. Owner: một nhóm phối hợp với phạm vi tách theo task con. Phụ thuộc: DATA-01, UI-01. Đạt khi validation/permissions, upload failure và chống gửi trùng được kiểm chứng; live writes chỉ trong phạm vi được cấp.
- [ ] TIME-01 — Log time, Calendar, Gantt/report theo phạm vi đã chốt. Owner: nhóm nghiệp vụ. Phụ thuộc: DATA-01, UI-01. Đạt khi filter, timezone, quyền và tổng giờ đối chiếu; mutation có bằng chứng hợp lệ.
- [ ] PARITY-01 — Đối chiếu feature matrix: module đã làm, chưa làm, mở Redmine gốc và kế hoạch giai đoạn sau. Owner: Discovery + QA. Phụ thuộc: WRITE-01, TIME-01. Đạt khi mọi mục có trạng thái và không còn claim parity không có bằng chứng.

## 3. Desktop, chất lượng và phát hành

- [ ] DESK-01 — Tauri commands/capabilities, native credential store, window/navigation, opener/download và runtime transport. Owner: Desktop. Phụ thuộc: FND-01, API-01. Dùng fixture khi chờ AUTH-01; hoàn thành sau tích hợp session. Đạt khi macOS/Windows smoke có artifact rõ.
- [ ] CI-01 — Pipeline check UI/Rust/contracts, web build, macOS DMG và Windows NSIS EXE trên runner tương ứng. Owner: Release. Phụ thuộc: FND-01. Đạt khi pipeline thực chạy và lưu artifact/version/checksum; không chỉ có YAML.
- [ ] QA-01 — Ma trận role/project, session, mutation, attachment, accessibility, parity web/desktop và lỗi mạng. Owner: QA. Phụ thuộc: PARITY-01, DESK-01. Soạn test plan song song ngay từ API-01; nghiệm thu sau tích hợp. Đạt khi bug gắn build ID và blocker được giải quyết hoặc chấp nhận rõ.
- [ ] REL-01 — Signing/notarization macOS, signing Windows, install/upgrade/uninstall, release notes và rollback. Owner: Release. Phụ thuộc: CI-01, QA-01. Đạt khi kiểm chứng artifact từng OS và ghi rõ bản ký/chưa ký; credentials do chủ dự án cung cấp qua secret store.
- [ ] WEB-01 — Đóng gói web + Rust gateway, cấu hình TLS/origin/session, health check và tài liệu deploy/rollback. Owner: Rust/API + Release. Phụ thuộc: CI-01, QA-01. Đạt khi smoke môi trường đích và phạm vi triển khai đã được giao rõ.

## Rủi ro và thông tin cần xác minh

- [ ] Đã GET form login thật bằng Rust và xác nhận CSRF; phiên đăng nhập công ty/live login trong app mới chưa xác minh.
- [ ] Chưa chốt môi trường/tài khoản test cho các thao tác ghi.
- [ ] Chưa chốt Git remote, CI provider, domain web, secret store, chứng chỉ ký và OS/architecture hỗ trợ.
- [ ] Chưa xác minh REST API, custom fields và plugins thực tế của Redmine công ty.

Các mục chưa xác minh không chặn phần nền tảng/thiết kế độc lập; coordinator ghi blocker ở đúng task phụ thuộc.
