# PROJ-01 — Tải và lọc cây dự án

| Web | Tauri | Kết quả |
| --- | --- | --- |
| GET /api/projects/explorer?onlyMine&includeInactive&createdSince&projectIds | explorer_load | ExplorerData |

- Rust trả danh sách phẳng `projects` và `tasks`; UI dựng cây trong `apps/web/src/projects/tree.ts`. Issue con nằm dưới issue cha khi cùng dự án và cha có trong kết quả; ngược lại nằm ở gốc dự án.
- Bộ lọc áp dụng tại Redmine trước khi phân trang. `createdSince` do UI tính theo ngày trên máy, lùi hai tháng. Chọn dự án yêu thích gồm mọi dự án con, kể cả khi dự án trung gian đã đóng.
- Đọc tuần tự từng trang vì công cụ cũ ghi nhận Redmine này chậm khi quét song song. ID dự án chia tối đa 100 mỗi truy vấn để URL ngắn. Ngừng tải trang mới sau 80 giây và báo người dùng thu hẹp bộ lọc.
- Đổi bộ lọc hủy lượt tải cũ: web ngắt request, desktop thay lượt đang chạy và không giữ khóa phiên trong lúc tải.
- Không cache dữ liệu Redmine; mỗi lần mở tab hoặc đổi bộ lọc đều tải lại.
- Yêu thích lưu `localStorage` khóa `estuary.favoriteProjects.v1.<userId>`, chỉ gồm ID dự án. Không đồng bộ giữa web, desktop, trình duyệt hoặc địa chỉ khác nhau.
- Sau khi log time chỉ cộng giờ vào chính issue đó. Công cụ cũ cộng cả issue cha, lệch với `spent_hours` khi tải lại.
- Link dự án và subtask trên desktop mở bằng lệnh native nhận ID, không nhận URL.
