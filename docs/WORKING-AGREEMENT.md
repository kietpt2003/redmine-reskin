# Quy tắc làm việc chung

## Mục tiêu và nguồn sự thật

- [ ] Giữ Rust cho tích hợp Redmine/backend/native và TypeScript cho giao diện dùng chung web/desktop theo `ARCHITECTURE.md`.
- [ ] Dùng `PROJECT-CHECKLIST.md` làm checklist tiến độ duy nhất. Task chi tiết và handoff chỉ lưu phạm vi, hợp đồng và bằng chứng.
- [ ] Đọc chỉ dẫn của công cụ đang sử dụng, tài liệu này, kiến trúc, checklist và task trước khi sửa. Chỉ dẫn hệ thống và yêu cầu trực tiếp của người dùng có ưu tiên cao hơn tài liệu repo.
- [ ] Ghi quyết định kỹ thuật thay đổi hợp đồng vào `docs/decisions/<task-id>.md`; cập nhật kiến trúc qua coordinator.

## Vai trò và quyền chỉnh sửa

| Vai trò | Trách nhiệm | Phạm vi mặc định |
| --- | --- | --- |
| Coordinator/PM | Chia task, xác nhận nhận việc, xử lý phụ thuộc, tích hợp | Checklist, hướng dẫn chung, lịch merge |
| Discovery/UX | Khảo sát Redmine, feature matrix, thiết kế, accessibility | `docs/discovery/`, `docs/design/` |
| Rust/API | Session, Redmine client, web gateway, domain | `crates/` |
| TypeScript/UI | Giao diện, state, routing, web/desktop transport | `apps/web/`, `packages/ui/` |
| Desktop/Release | Tauri, quyền native, installers, pipeline | `apps/desktop/`, CI theo task |
| QA/Reviewer | Review độc lập, kiểm chứng, báo lỗi theo artifact | `tests/`, handoff/review theo task |

Một người có thể giữ nhiều vai trò; reviewer cho thay đổi chức năng nên khác implementer. Coordinator là một người hoặc agent được chỉ định rõ, không mặc định agent nào cũng là coordinator. Người vào đầu tiên khi chưa có coordinator có thể nhận vai trò bootstrap và ghi danh tính, phiên và thời gian vào checklist trước khi phân công. Các phiên khác chỉ đọc bảng điều phối cho tới khi coordinator xác nhận nhận việc; không tự bầu thêm coordinator.

## Quy trình nhiều người và nhiều agent

1. Kiểm tra workspace, `git status` nếu đã có Git, task đang chạy và thay đổi chưa commit. Không reset, stash hoặc ghi đè công việc của người khác.
2. Gửi yêu cầu nhận task cho coordinator, kèm ID người/agent, session ID, branch, worktree và phạm vi file cần sửa.
3. Coordinator là người duy nhất ghi bảng phân công trong checklist: task, owner, trạng thái, phụ thuộc, branch/worktree, phạm vi file và heartbeat UTC. Chờ xác nhận qua kênh chung trước khi bắt đầu sửa. Nếu công cụ không có kênh nhắn, dùng người vận hành chuyển yêu cầu và xác nhận; không coi việc sửa bảng ở branch cá nhân là đã giữ chỗ.
4. Sau khi Git được thiết lập, mỗi cộng tác viên dùng branch `task/<id>-<slug>` và worktree riêng. Không chạy hai agent ghi chung một worktree. Nếu buộc dùng chung thư mục, coordinator cấp phạm vi file không chồng nhau; thao tác Git/index, manifest và lockfile được tuần tự hóa.
5. Chạy song song các task không có phụ thuộc thực. Task đang chờ API được làm UI với fixture/hợp đồng đã thống nhất; không tự suy đoán payload production. Chỉ phần tích hợp phụ thuộc mới phải chờ.
6. Shared files (`package.json`, lockfiles, root Cargo manifest, CI, contracts và tài liệu điều phối) cần owner duy nhất trong từng đợt. Agent khác gửi đề xuất, không tự sửa cùng lúc. Thay đổi contract phải thông báo cho bên tiêu thụ và xác định thứ tự tích hợp.
7. Gửi heartbeat khi bắt đầu, khi có thay đổi trạng thái và tối đa mỗi 30 phút đang làm. Khi mất phiên, task thành BLOCKED sau khi coordinator xác nhận; không tự chiếm task chỉ vì heartbeat cũ. Bàn giao trước khi chuyển owner; kiểm tra diff còn lại.
8. Implementer ghi handoff theo mẫu vào file riêng `docs/handoffs/<TASK-ID>-<owner>.md`, rồi chuyển REVIEW qua coordinator. Reviewer ghi kết quả và lỗi; coordinator tích hợp tuần tự, xử lý conflict với owner và cập nhật checklist.
9. Chỉ DONE sau khi đạt tiêu chí chấp nhận, có bằng chứng và đã tích hợp vào branch đích. Khi merge xong, chạy lại kiểm tra tích hợp bị ảnh hưởng. Không force push hoặc xóa branch/worktree đang có người dùng.

Quy trình áp dụng cho người, Codex, Claude và các cooperator khác. Chỉ dùng sub-agent khi người dùng hoặc chỉ dẫn áp dụng yêu cầu/cho phép rõ việc phân công agent; mỗi sub-agent vẫn phải có task, owner, phạm vi và handoff. Không tự tạo agent cho công việc chỉ cần một người. Các agent độc lập đã được người vận hành khởi chạy có thể tham gia cùng quy trình nhận việc.

## Redmine và dữ liệu

- [ ] Ưu tiên phiên đã được người dùng cấp hoặc luồng xác thực hợp lệ dựa trên mã tham khảo; xác minh danh tính và quyền trước thao tác ghi.
- [ ] Hiểu “bypass luồng đăng nhập” trong dự án này là giảm thao tác nhập lại nhờ session hợp lệ/đăng nhập tự động. Giữ nguyên xác thực, CSRF, TLS và phân quyền upstream.
- [ ] Phiên Chrome hiện tại không tự truyền sang trình duyệt khác, Tauri hoặc web gateway. Xác minh cách cấp phiên cho từng runtime; không mặc định đã kết nối.
- [ ] Mặc định khảo sát production chỉ đọc. Mọi thử nghiệm tạo/sửa/xóa issue, log time hoặc upload dùng môi trường/tài khoản test và phạm vi được người dùng cho phép; ghi rõ dữ liệu đã tác động.
- [ ] Không đưa password, API key, cookie, CSRF token, hồ sơ browser hoặc dữ liệu nội bộ vào Git, log, ảnh bàn giao hay fixture. Dùng fixture đã ẩn danh; bảo vệ credential trong OS credential store ở desktop và server secret store ở web.
- [ ] Tách lỗi phiên khỏi lỗi quyền/validation. Không logout toàn app vì 403/422 nghiệp vụ; không tự retry mutation có nguy cơ tạo trùng.
- [ ] Không hardcode ID tracker/status/custom field từ ví dụ cũ. Khảo sát schema và workflow hiện tại theo project, tracker và quyền người dùng.

## Definition of Done và bàn giao

- [ ] Có tiêu chí chấp nhận và phạm vi thay đổi rõ; chức năng phù hợp quyền Redmine.
- [ ] Đã review diff, xử lý lỗi và chạy kiểm tra phù hợp: TypeScript/lint/build cho UI; fmt/clippy/test cho Rust sau khi có toolchain; E2E cho hành vi quan trọng.
- [ ] Với docs-only: chạy kiểm tra link nội bộ, đồng bộ hai entrypoint và task/dependency; không yêu cầu dựng app chưa tồn tại.
- [ ] Phân biệt mock, live, static, build và smoke trên thiết bị. Không đánh dấu luồng live đạt chỉ từ fixture hoặc HTTP 200.
- [ ] Handoff ghi commit/base, file, hợp đồng, lệnh và kết quả kiểm tra, phần chưa kiểm tra, lỗi còn lại, bước tiếp theo.
- [ ] Bản QA/release có version + build ID/commit, platform/architecture và checksum artifact; bug phải chỉ rõ artifact được test.
- [ ] Không publish, deploy hay phát hành chỉ vì build thành công. Thực hiện khi nằm trong phạm vi người dùng đã giao.

## Bắt đầu lại sau gián đoạn

- [ ] Đọc checklist, task và handoff mới nhất; kiểm tra branch, diff và artifact hiện tại.
- [ ] Xác minh lại thông tin dễ đổi: endpoint, phiên, schema, quyền, dependency và lệnh build.
- [ ] Gửi coordinator trạng thái thực tế, blocker và phần sẽ làm; nhận xác nhận phạm vi trước khi tiếp tục chỉnh sửa.
