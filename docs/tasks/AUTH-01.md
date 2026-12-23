# AUTH-01 — Nền tảng và đăng nhập Redmine

Owner/coordinator: Codex / phiên triển khai đăng nhập 2026-12-23.
Reviewer: chưa có reviewer độc lập; self-review và kiểm tra tự động đã thực hiện.
Branch/worktree/base: workspace gốc, một writer, chưa có Git.
Trạng thái/heartbeat: xem PROJECT-CHECKLIST.md.

## Phạm vi được giao

Theo yêu cầu “Thiết lập cơ bản trước đi, có thể login vào được, logic tương tự như bên my-only-tool”: dựng core Rust, gateway, UI TypeScript và Tauri auth trước discovery toàn bộ. Coordinator xác nhận phạm vi trong checklist; không có writer khác. Tạm điều chỉnh thứ tự task cha để không chặn scope người dùng đã ưu tiên.

File được cấp: root Cargo/npm manifests/lockfiles/toolchain, apps/, crates/, packages/contracts/, tests/, scripts/, .gitignore, .env.example, README và tài liệu điều phối/handoff. Repo tham khảo chỉ đọc.

## Tiêu chí

Web và desktop có form username/password, giữ cookie upstream ở Rust, gửi CSRF đúng, xác minh identity sau login, phân biệt lỗi quyền/hết phiên, logout và ngăn gửi trùng. Không lưu password hoặc mặc định dùng được phiên Chrome. Có fixture/integration/browser tests, build web/native, public login probe và lệnh chạy rõ ràng.

## Giới hạn nghiệm thu

Live login tài khoản thật cần người dùng nhập trực tiếp UI. Windows smoke/release signing, remembered-login/2FA và các màn hình nghiệp vụ chưa thuộc phần triển khai cơ bản này. Vì các task cha yêu cầu review/live/Windows rộng hơn, chúng giữ REVIEW, không tick DONE.

## Hợp đồng và bàn giao

Xem `docs/decisions/AUTH-01.md`, `packages/contracts/src/index.ts` và `docs/handoffs/AUTH-01-codex.md`. API-01 cung cấp contract auth ban đầu; contract nghiệp vụ còn lại sẽ bổ sung khi khảo sát projects/issues.
