# PROJ-01 — Tab Dự án theo Project Explorer

Owner/session: Claude Code, chủ dự án giao trực tiếp qua hội thoại.
Reviewer: chưa có.
Branch/worktree/base commit: feature/Project_Overview / workspace gốc / e31a9ac.
Trạng thái: REVIEW. Bảng điều phối chưa cập nhật vì PROJECT-CHECKLIST.md đang được sửa ở task/DEPLOY-01-cloudflare-github; coordinator bổ sung khi tích hợp.

## Kết quả cần đạt

Cây dự án/dự án con/issue/subtask giống tab Project Explorer của my-only-tool, có tìm kiếm và bốn bộ lọc: Only My Tasks (tắt), Created: Last 2 Months (bật), Include Inactive Projects (tắt), Only Favorite Projects (bật nếu có dự án yêu thích trên máy).

## Phạm vi

`apps/web/src/`, `crates/`, `apps/desktop/src-tauri/`, `packages/contracts/`, `tests/browser/`, docs PROJ-01. Không sửa file DEPLOY-01 đang giữ: .gitignore, PROJECT-CHECKLIST.md, README.md, docs/ARCHITECTURE.md, package.json, package-lock.json.

## Phụ thuộc và hợp đồng

CAL-01 (API key, sửa issue, log time). Xem [quyết định](../decisions/PROJ-01.md) và [bàn giao](../handoffs/PROJ-01-claude.md).
