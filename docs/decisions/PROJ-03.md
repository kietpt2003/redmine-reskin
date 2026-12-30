# PROJ-03 — Đọc dự án theo nhu cầu

| Web | Tauri | Kết quả |
| --- | --- | --- |
| GET /api/projects | project_list | ProjectItem[] (chỉ dự án đang hoạt động) |
| POST /api/projects/tasks | project_tasks | TaskPage (25 issue của một dự án) |

- Mở tab chỉ đọc danh sách dự án: một request cho mỗi 100 dự án, không đọc issue. Chọn dự án, đổi bộ lọc hoặc bấm Tải thêm: một request `issues.json` với `limit=25`. Kích thước trang cố định ở server, UI không tăng được.
- Không tải trước, không tự tải khi cuộn, không tự thử lại khi lỗi. Thao tác liên tiếp chờ 350 ms rồi chỉ đọc lựa chọn cuối. Tìm tiêu đề chỉ gửi khi nhấn Enter hoặc nút Tìm.
- Khác PROJ-01 (không cache): UI giữ trong RAM danh sách dự án 30 phút và mỗi danh sách issue 5 phút, theo tài khoản. Xóa khi đăng xuất hoặc hết phiên; không ghi xuống đĩa. Nút Tải lại đọc mới dự án đang xem. Đổi lại, thay đổi của người khác có thể hiện trễ tối đa 5 phút.
- Không hiện số issue cạnh từng dự án vì phải thêm một request cho mỗi dự án. Danh sách không gồm issue của dự án con.
- Các request đầu của phiên có thể kèm một lần đọc `my/api_key`, như các tab khác.
