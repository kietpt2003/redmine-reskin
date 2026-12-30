# Đề xuất thuật toán chấm điểm issue và gợi ý công việc cá nhân

Phiên bản đề xuất: `issue-advisor-v1`, ngày 2026-12-25. Task: [SCORE-01](../tasks/SCORE-01.md). Trạng thái: thiết kế để review, chưa triển khai.

## 1. Mục tiêu và nguyên lý

Mỗi issue được chuyển thành các tín hiệu số theo bảng quy tắc cố định. Tổng có trọng số tạo điểm ưu tiên từ 0 đến 100; các luật độc lập tạo gợi ý tách sub-task, kiểm tra tiến độ, rà soát estimate và bổ sung log time. Cùng dữ liệu, thời điểm đánh giá, múi giờ và cấu hình sẽ cho cùng kết quả.

Không dùng LLM, embedding, mô hình học máy hoặc dịch vụ AI ở bất kỳ bước đánh giá nào. Nội dung gợi ý dùng mẫu câu và mã lý do cố định. Các ngưỡng dưới đây là mặc định đề xuất để thử nghiệm, chưa phải kết quả hiệu chỉnh thực tế.

**Điểm cao nghĩa là cần xem xét sớm**, không chứng minh task có giá trị cao hơn, làm tốt hơn hoặc người phụ trách làm việc nhiều hơn. Không cộng điểm thành KPI, xếp hạng nhân viên hoặc thưởng theo số sub-task/giờ log.

```mermaid
flowchart TD
    A[Snapshot issue và quyền của user] --> B[Chuẩn hóa và kiểm tra độ đầy đủ]
    B --> C[Tách hàng xử lý và hàng cần gỡ chặn]
    C --> D[Tính điểm và lý do]
    B --> E[Áp dụng luật sub-task, log time và tiến độ]
    D --> F[Danh sách ưu tiên và bản nháp gợi ý]
    E --> F
    F --> G[User xem và sửa bản nháp]
    G --> H[Kiểm tra lại dữ liệu và quyền trước khi lưu]
```

## 2. Phạm vi issue và dữ liệu đầu vào

Mặc định chỉ xếp ưu tiên issue đang mở có `assigned_to.id == current_user.id`, kể cả sub-task. Issue do user tạo hoặc theo dõi nhưng giao người khác nằm ở danh sách theo dõi riêng. Issue giao cho nhóm chỉ vào hàng cá nhân sau khi user chọn nhận trách nhiệm; không tự coi thành việc của mọi thành viên.

Issue đóng không vào hàng thực thi, nhưng vẫn có thể xuất hiện trong gợi ý log time cho công việc thực tế đã làm. Không đoán đóng/mở từ tên hoặc `done_ratio == 100`; cần mapping metadata status. Khi chưa biết trạng thái hoặc assignee, đưa vào nhóm cần xác minh và không trả điểm xếp hạng.

| Dữ liệu | Mục đích | Tình trạng trong source hiện tại |
| --- | --- | --- |
| ID, project, tracker, status, assignee, priority, progress, start/due | Phạm vi và ưu tiên | `Task` trong contract hiện có |
| `created_on`, `updated_on` | Tuổi issue và fallback cho hoạt động | `Task` có; không đồng nghĩa user đã làm việc |
| Description, parent, danh sách con | Chọn mẫu và kiểm tra tách việc | `Issue` có description; `ExplorerTask` có parent; cần ghép dữ liệu và kiểm tra đủ trang |
| Estimate trực tiếp và giờ đã log trực tiếp trên issue | Cảnh báo vượt estimate | Editor có field `estimated_hours`; explorer có `spent_hours`, nhưng chưa đủ bảo đảm phân biệt tổng cha/con; cần adapter bổ sung và xác minh semantics |
| Journal tiến độ/trạng thái, dependency có hướng, metadata status/priority | Tín hiệu chính xác hơn | Chưa có đầy đủ trong `Task`; cần discovery và contract mới khi triển khai |
| Time entry ID, user, issue, ngày, giờ, activity | Đối chiếu log time cá nhân | `TimeEntry` hiện có; cần đọc đủ ngày và phân trang |
| Timer hoặc bảng thời gian được user xác nhận | Tạo số giờ nháp có căn cứ | Đầu vào mới được đề xuất; chưa có trong contract hiện tại |
| Quyền, tracker hợp lệ, activity, required/custom fields | Kiểm tra hành động | Dùng form/editor/subtask/time-log options hiện có, đọc lại trước khi lưu |

Nguồn đối chiếu: [contract TypeScript](../../packages/contracts/src/index.ts), [Task Rust](../../crates/redmine-core/src/tasks.rs), [Calendar/TimeEntry Rust](../../crates/redmine-core/src/calendar.rs), [Worker editor](../../apps/worker/src/editor.ts). Các link này chỉ mô tả code local, không xác nhận dữ liệu Redmine production.

Snapshot phải có `user_id`, `as_of` UTC, timezone IANA, `rule_version`, hash cấu hình, thời điểm fetch và cờ đầy đủ theo từng nguồn. Khử trùng issue/time entry theo ID; kiểm tra lỗi từng trang. Nếu chưa tải hết issue, chỉ gọi là “ưu tiên trong các issue đã tải”, không tuyên bố top toàn bộ công việc.

Giữ ba trạng thái dữ liệu: có giá trị, xác nhận không có, chưa biết. Ví dụ không có deadline là dữ kiện hợp lệ; timeout khi đọc deadline là chưa biết. Field bị ẩn do quyền không được chuyển thành 0 hoặc giá trị suy đoán.

## 3. Điểm ưu tiên 0–100

Định nghĩa `clamp(x, a, b) = min(b, max(a, x))`. Mỗi tín hiệu thuộc `[0, 1]`.

```text
priority_score = round_half_up(35*D + 25*P + 15*S + 15*B + 10*E, 1)
```

Tính đầy đủ với độ chính xác nội bộ, chỉ làm tròn khi xuất kết quả. Không làm tròn từng thành phần trước khi cộng.

### 3.1. D — Độ gấp theo hạn, tối đa 35 điểm

`d = due_date - today` theo số ngày lịch ở timezone cấu hình; date-only không đổi thành UTC rồi dịch ngày.

| Khoảng hạn | D |
| --- | ---: |
| Quá hạn hoặc đến hạn hôm nay: `d <= 0` | 1.00 |
| Còn 1–2 ngày | 0.85 |
| Còn 3–5 ngày | 0.60 |
| Còn 6–10 ngày | 0.30 |
| Còn hơn 10 ngày | 0.10 |
| Xác nhận không có deadline | 0.00 |

Deadline sai định dạng hoặc nằm trước start date: không dùng D, gợi ý sửa kế hoạch. Ngày nghỉ không làm thay đổi D ở v1; số ngày làm việc chỉ dùng trong cảnh báo tiến độ bên dưới. Quá hạn lâu không tự tăng điểm vô hạn.

### 3.2. P — Mức ưu tiên nghiệp vụ, tối đa 25 điểm

Mapping do quản trị cấu hình theo **priority ID trong project/instance**, không dựa vào thứ tự ID hay dịch tên bằng suy đoán. Mặc định đề xuất: thấp `0.25`, bình thường `0.50`, cao `0.75`, khẩn `1.00`. Nhiều priority có thể cùng một mức. Priority chưa map là chưa biết, cần cấu hình; không mặc định thành “bình thường”.

### 3.3. S — Thời gian chưa có tiến triển, tối đa 15 điểm

```text
S = clamp(days_since_meaningful_activity / 5, 0, 1)
```

Meaningful activity gồm journal đổi status, progress, quan hệ blocker, hoặc time entry hợp lệ gắn issue. Đổi assignee bắt đầu lại mốc theo dõi trách nhiệm; comment và sửa chính tả không reset mốc. Mốc ban đầu là thời điểm giao cho user nếu có, nếu không thì ngày tạo issue. Dùng ngày lịch đã trôi qua, không phải ngày làm việc.

Nếu journal chưa đủ nhưng có `updated_on`, có thể dùng thời điểm này làm fallback, gắn nhãn “hoạt động gần nhất, độ chính xác hạn chế”; không gọi đó là tiến triển đã xác nhận. Điểm dùng fallback là tạm tính và được ghi rõ trong coverage. Time entry ghi muộn dùng ngày `spent_on` theo timezone; loại ngày tương lai khỏi phép đo. Không có mốc đáng tin thì S chưa biết.

### 3.4. B — Tác động gỡ chặn, tối đa 15 điểm

```text
B = min(number_of_distinct_visible_open_issues_blocked_by_this_issue / 5, 1)
```

Chỉ đếm dependency trực tiếp có hướng `this issue blocks other issue`; không đếm parent/child, liên kết “related”, issue trùng hoặc đã đóng. Dependency có thể thuộc người khác nhưng chỉ dùng dữ liệu user có quyền xem. Nếu chưa xác minh chiều relation hoặc trạng thái bên kia thì thành phần chưa biết.

Không tiết lộ issue bị ẩn. Giá trị này chỉ phản ánh phạm vi nhìn thấy, không tuyên bố tác động toàn hệ thống. Không dùng quan hệ do người dùng tự thêm làm bằng chứng giá trị kinh doanh.

### 3.5. E — Áp lực estimate, tối đa 10 điểm

Chỉ bật khi issue đang mở, progress dưới 100%, có estimate trực tiếp `e > 0`, và tổng giờ log trực tiếp `h` đọc đầy đủ:

```text
E = clamp((h/e - 0.8) / 0.4, 0, 1)
```

Đã dùng 80% estimate: E bằng 0; dùng 100%: E bằng 0.5; dùng từ 120%: E bằng 1. Progress 100% hoặc xác nhận chưa có estimate: E bằng 0 và hiển thị gợi ý thích hợp thay vì suy đoán còn việc. Không dùng `total_spent_hours` gộp cha/con để tính lại trên từng cấp.

Giờ ở đây là giờ trực tiếp của **mọi contributor** để đo ngân sách issue; gợi ý log time ở mục 7 chỉ dùng giờ của current user. Nếu user chỉ xem được giờ cá nhân thì E chưa biết. Estimate 0/âm/không hữu hạn là lỗi dữ liệu; không chia cho 0.

### 3.6. Dữ liệu thiếu và độ bao phủ

Không chuẩn hóa lại trọng số trên các thành phần còn lại: thiếu deadline không được khiến priority chiếm 100% tổng điểm. Với thành phần chưa biết, dùng 0 để tính **cận dưới**, cộng trọng số chưa biết để tạo cận trên:

```text
coverage = sum(weight_of_known_component) / 100
score_min = weighted_sum_of_known_components
score_max = score_min + sum(weight_of_unknown_components)
```

Khi đầy đủ: hiển thị điểm đơn. Khi thiếu: hiển thị khoảng, ví dụ `55–80/100, độ bao phủ 75%`, không trình bày 55 như một điểm đầy đủ. Fallback của S có giá trị tính toán nhưng không tính là nguồn đã xác nhận khi đo coverage; S được xem là chưa biết cho khoảng chính thức, giá trị fallback chỉ hiển thị tham khảo.

V1 dùng ngưỡng đề xuất `coverage >= 0.75` để tham gia thứ tự tạm tính; nhóm dưới ngưỡng nằm ở “cần bổ sung dữ liệu”. Coverage chỉ là độ đầy đủ tín hiệu, không phải xác suất đúng. Hai khoảng chồng nhau phải có nhãn chưa đủ bằng chứng để kết luận thứ tự chắc chắn.

### 3.7. Phân hàng và sắp xếp

1. **Có thể thực hiện**: issue mở giao user, không có blocker mở đã xác nhận, start date không ở tương lai.
2. **Cần gỡ chặn**: issue có blocker mở; vẫn tính điểm nhưng gợi ý liên hệ/gỡ chặn trước.
3. **Chưa đến ngày bắt đầu**: start date ở tương lai. Quá hạn trước start date là lỗi kế hoạch cần sửa.
4. **Cần xác minh**: chưa biết status, assignee, readiness hoặc coverage dưới ngưỡng.

Chưa đọc dependency không đồng nghĩa không có blocker; readiness chưa biết đưa vào hàng xác minh. Issue vừa có blocker vừa chưa tới start date nằm ở hàng gỡ chặn, kèm cả hai lý do. Vòng dependency đưa các issue liên quan sang hàng gỡ chặn với cảnh báo chu trình, không đệ quy vô hạn.

Trong mỗi hàng đủ dữ liệu, sort theo cận dưới giảm dần, due date tăng dần (không có để cuối), priority đã map giảm dần, created date tăng dần, cuối cùng issue ID tăng dần. Không có một hàng top chung che mất blocker. Parent và child vẫn có điểm riêng, nhưng nhóm cùng cây để tránh hiểu nhầm phải thực hiện đồng thời mọi cấp; không cộng điểm cha/con.

## 4. Tín hiệu tiến độ và gợi ý bổ sung

Các cảnh báo dưới đây không làm tăng điểm lần thứ hai cho cùng một tín hiệu:

| Mã luật | Điều kiện | Gợi ý |
| --- | --- | --- |
| `PLAN_MISSING` | Issue mở không có estimate hoặc deadline | Bổ sung kế hoạch khi phù hợp với tracker, không ép mọi task có deadline |
| `PROGRESS_REVIEW` | Có đủ start/due, lịch làm việc và progress; trễ kế hoạch tuyến tính ít nhất 20 điểm phần trăm | Kiểm tra progress hoặc điều chỉnh kế hoạch |
| `ESTIMATE_REVIEW` | E > 0 | Rà soát phần việc còn lại và estimate |
| `STATE_REVIEW` | Status mở nhưng progress 100%, hoặc status đóng nhưng progress dưới 100% | Kiểm tra quy tắc workflow, không tự sửa trạng thái |
| `UNBLOCK` | Có blocker mở hoặc chu trình | Hiển thị dependency nhìn thấy và hành động gỡ chặn |
| `WIP_REVIEW` | User có hơn 3 issue ở status được map là đang thực hiện | Gợi ý tập trung tối đa 3 việc; chưa map status thì bỏ luật |

Với cảnh báo tiến độ: `expected = 100 * elapsed_workdays / planned_workdays`, chặn về `[0,100]`. Đếm ngày làm việc bao gồm hai đầu start/due, chỉ tính ngày đã kết thúc trước today cho elapsed; today kết thúc rồi mới tính vào ngày tiếp theo. Nếu chưa bắt đầu, expected bằng 0; sau due, expected bằng 100. `lag = expected - done_ratio`.

Phải cấu hình timezone, tuần làm việc và ngày nghỉ; thiếu lịch thì bỏ cảnh báo này. Start bằng due trên ngày làm việc có mẫu số 1; không có ngày làm việc trong khoảng hoặc due trước start thì báo lỗi kế hoạch. Tiến độ tuyến tính chỉ là mốc kế hoạch, không phản ánh đúng mọi loại việc; có thể tắt theo tracker. Không suy từ lag ra năng suất hay số giờ đã làm.

## 5. Gợi ý tạo sub-task

### Điều kiện đề xuất

Chỉ xét issue mở và user có quyền xem form tạo con. Đề xuất xem xét tách khi ít nhất một điều kiện đúng:

- Estimate trực tiếp từ 16 giờ trở lên.
- Còn tối đa 2 ngày đến hạn, và remaining estimate do user nhập lớn hơn 8 giờ; quá hạn cũng thuộc điều kiện này.
- Checklist có ít nhất 3 mục chưa hoàn thành độc lập, hoặc có ít nhất 3 work package có cấu trúc do user đánh dấu. Không suy luận tính độc lập từ văn bản tự do.

Ưu tiên remaining estimate được user nhập; nếu chưa có, dùng `estimated_hours * (1 - done_ratio/100)` làm **ước lượng kế hoạch**, không phải thời gian chắc chắn còn lại. Không dùng `estimate - spent` để khẳng định remaining bằng 0 khi đã vượt estimate. Nếu hai nguồn remaining mâu thuẫn, hiển thị để user chọn.

Issue đã có con không tự sinh thêm một bộ con mặc định. Chỉ xét work package chưa có đối ứng sau khi đọc đủ danh sách con. Nếu không có phần việc cụ thể hoặc mẫu phù hợp thì chỉ nhắc “xem xét tách việc”, không tạo tiêu đề con ngẫu nhiên.

### Chọn và điền mẫu bằng luật

1. Chọn template theo mapping cấu hình `project + tracker + structured_category`; nếu không có thì dùng mapping `tracker`. Không phân loại bằng model hoặc đoán tracker từ subject.
2. Ví dụ template feature: UI, tích hợp API, kiểm thử; template bug: tái hiện, sửa lỗi, hồi quy. Chỉ đề xuất phần đã được user chọn là cần làm và chưa hoàn thành, không mặc định mọi bug đều cần đủ ba sub-task.
3. Tiêu đề dùng mẫu `[Tên phần việc] — [subject cha]`. Mô tả lấy checklist/mẫu acceptance criteria đã cấu hình; user bổ sung yêu cầu nghiệp vụ. Không tự bịa nội dung giải pháp.
4. Nếu có remaining `r > 8h`, số phần gợi ý `n = min(5, ceil(r/8))`, yêu cầu n ít nhất 2. Đây là mục tiêu chia nhỏ, không ép số lượng nếu công việc không tách được. Nếu r lớn hơn 40h, đề nghị chia giai đoạn vì giới hạn 5 phần không thể bảo đảm mỗi phần <= 8h.
5. Giờ nháp từng phần chỉ tính khi template có hệ số effort được cấu hình và user đã chọn các phần: `child_estimate_i = r * factor_i / sum(factors_selected)`. Tính bằng phút, phân bổ số dư theo phần dư lớn nhất, hòa thì theo template item ID. Không có factor hoặc remaining thì để estimate trống. Làm tròn không làm tổng vượt r; trường hợp remaining không quy đổi được sang phút nguyên thì user xác nhận số phút trước.
6. Kiểm tra trùng bằng source checklist ID/template item ID đã gắn với child; fallback so tiêu đề đã chuẩn hóa Unicode NFKC, lowercase, gộp khoảng trắng. Trùng chính xác thì nhắc mở child đã có. Tương tự token Jaccard >= 0.8 chỉ hiển thị “có thể trùng”, không tự loại vì có thể khác phạm vi. Token hóa theo chữ/số Unicode, bỏ dấu câu, không tự bỏ dấu tiếng Việt; tập token rỗng không so độ tương tự.
7. User sửa/chọn từng bản nháp. Trước khi lưu, đọc lại tracker, quyền đặt parent, required/custom fields và danh sách con. Không hardcode ID; dùng form thật và chỉ lưu sau thao tác xác nhận của user.

Không tự gán deadline bằng cách chia đều số ngày. Assignee và deadline của con để user chọn theo quyền. Estimate cha có thể bị Redmine tự tổng hợp từ con; phải khảo sát cấu hình trước khi đề xuất cập nhật, không cộng cả estimate cha và con trong tổng khối lượng.

## 6. Ví dụ chấm điểm và tách việc

Snapshot giả lập, tất cả nguồn đầy đủ và đã map; giờ và issue đều là dữ liệu minh họa:

| Thành phần | Issue A | Điểm đóng góp |
| --- | --- | ---: |
| D | Quá hạn 1 ngày: 1.00 | 35.00 |
| P | Cao: 0.75 | 18.75 |
| S | 3 ngày chưa có hoạt động có ý nghĩa: 3/5 | 9.00 |
| B | Chặn 2 issue đang mở nhìn thấy: 2/5 | 6.00 |
| E | Estimate 24h, đã log trực tiếp 24h, progress 50%: 0.50 | 5.00 |
| Tổng | 73.75, round-half-up một chữ số | **73.8/100** |

Issue A không có blocker, nên nằm ở hàng có thể thực hiện. Hiển thị “quá hạn, ưu tiên cao, đã dùng hết estimate”, kèm nhắc xem lại estimate. Hệ thống không kết luận user đã làm 24h: đây là tổng mọi contributor trên issue.

Vì estimate >= 16h, luật tách việc được kích hoạt. Nếu user chưa cung cấp remaining, planning proxy là `24*(1-0.5) = 12h`, gợi ý mục tiêu 2 phần. Chỉ khi có hai work package được chọn và factor 2:1 mới điền nháp 8h và 4h. Những con số này là estimate cần review; không tạo log time 12h.

Issue B có D=0.60, P=0.50, S=0.20, B=0, E=0: tổng `21+12.5+3 = 36.5`. B thấp hơn A trong cùng hàng. Nếu B đang bị chặn, B chuyển sang hàng gỡ chặn thay vì được đề nghị bắt đầu ngay.

Nếu chỉ thiếu P trên A, kết quả chính thức là `55.0–80.0`, coverage 75%, kèm yêu cầu map priority. Không tự lấy 73.8 từ tên “cao”.

## 7. Gợi ý log time có căn cứ

### Mức 1 — Chỉ nhắc kiểm tra

Có journal cho thấy current user đổi progress/status hôm nay nhưng không tìm thấy log time cá nhân trên issue/ngày đó sau khi đã đọc đủ: gợi ý “Bạn có làm việc trên issue này không? Kiểm tra log time”. Để trống số giờ. Nếu chỉ biết `updated_on`, không suy ra ai đã làm và không kích hoạt lời nhắc cá nhân này.

Không lấy `8h - tổng giờ trong ngày`, estimate, progress, số commit hoặc khoảng cách giữa hai comment để tự điền giờ. Không log đủ 8h mặc định; năng lực/ngày chỉ dùng hiển thị đối chiếu nếu user cấu hình.

### Mức 2 — Điền nháp từ thời gian được xác nhận

Nguồn được chấp nhận: timer có start/stop/pause được user xác nhận, hoặc bảng thời gian thực tế user nhập. V1 đề xuất hỗ trợ nguồn này sau, chưa có timer trong ứng dụng hiện tại.

```text
confirmed_minutes = duration_of_confirmed_nonoverlapping_intervals_for_issue_and_day
already_accounted_minutes = minutes_linked_to_verified_saved_time_entries
draft_minutes = max(0, confirmed_minutes - already_accounted_minutes)
```

Chỉ trừ time entry có liên kết xác minh với phiên làm việc hoặc được user xác nhận là đã bao phủ phút nào. Time entry hiện có cùng issue/ngày nhưng không rõ liên kết phải đưa ra đối chiếu, không tự trừ hoặc tự tạo thêm vì có nguy cơ tính hai lần. Nếu user không xem được đầy đủ log của chính mình trong ngày thì chỉ nhắc, chưa đưa ra số giờ nháp.

Interval dùng thời điểm UTC để tính elapsed time, cắt tại ranh giới ngày theo timezone IANA; hỗ trợ ngày DST 23/25h. Gộp interval trùng của cùng issue trước khi tính, loại pause. Các interval chồng giữa nhiều issue cần user phân bổ trước khi tạo nháp. Lưu liên kết số phút đã được bao phủ để không dùng cùng một phút cho nhiều draft.

Mặc định không làm tròn lên giờ làm thực tế. Nếu tổ chức yêu cầu bước làm tròn, nêu rõ quy tắc trong cấu hình và yêu cầu user xác nhận phần thay đổi. Khi chuyển số phút thành decimal hours phải giữ nhất quán precision mà upstream chấp nhận và hiển thị sai số quy đổi; không tạo entry 0h sau làm tròn.

Ví dụ user xác nhận đã làm 150 phút trên A ngày 25/12; một entry 60 phút đã được xác nhận bao phủ một phần phiên đó. Nháp còn 90 phút = **1.5h**. Dù tổng ngày hiện chỉ có 5h, hệ thống không nâng thành 3h để đủ 8h. Nếu entry 60 phút chưa được đối chiếu, tạm dừng nháp số giờ để user xác nhận.

Activity lấy từ form hợp lệ; không chọn theo ID hardcode. Ngày làm việc lấy theo interval thực tế hoặc ngày user chọn, không mặc định ngày tạo issue. Comments dùng mẫu có thể sửa, ví dụ `Thực hiện: [subject]`; không bịa mô tả kết quả.

### Lưu và chống trùng

Mỗi nháp có fingerprint gồm user, issue, ngày, source IDs, phần thời gian được phân bổ và rule version. Fingerprint ổn định là khóa dedupe nội bộ, không giả định Redmine hỗ trợ idempotency key. Khi cấu hình đổi phải đối chiếu cả source allocation cũ để không tạo lại phút đã log.

Đọc lại log time và quyền trước khi user lưu, chỉ cho một yêu cầu đang xử lý trên cùng draft. Khi triển khai nhiều tab/device, cần ledger theo user và atomic claim ở backend dùng chung; desktop chỉ có ledger local thì phải ghi rõ không bảo đảm chống trùng xuyên thiết bị.

Nếu timeout hoặc upstream báo đã lưu nhưng không đọc được phản hồi (`TimeLogSave.entry == null`), giữ trạng thái “cần đối chiếu”, không retry tự động. Đọc lại và để user xác nhận entry khớp trước khi đánh dấu thành công hoặc cho phép thử lại. Rule engine không tự gọi mutation khi chỉ refresh danh sách.

## 8. Kết quả trả về và cách hiển thị

Đây là schema ý tưởng, chưa thêm vào `packages/contracts`:

```text
IssueAdvice {
  issue_id, user_id, as_of, timezone, rule_version, config_hash,
  snapshot_completeness, source_fetched_at,
  queue, score_min, score_max, coverage,
  factors: [{ code, value_or_null, weight, source, quality }],
  reasons: [{ rule_code, observed_value, threshold, message_key }],
  suggestions: [{ type, fingerprint, draft, missing_fields, can_submit }]
}
```

Với issue chưa xác minh được status/assignee, các trường score để null. UI hiển thị điểm/khoảng, hàng xử lý, độ bao phủ và tối đa ba lý do chính, mở rộng được toàn bộ công thức. Ví dụ: `73.8 · Quá hạn 1 ngày · Ưu tiên cao · Đã dùng hết estimate`. Mỗi suggestion giải thích điều kiện đã kích hoạt, nguồn dữ liệu và trường user còn cần điền.

Không thêm nút “tự động log toàn bộ”. Hành động tạo sub-task/log time mở bản nháp; quyền thiếu thì giải thích và không cho gửi. Người dùng có thể bỏ qua/snooze gợi ý theo fingerprint; chỉ hiện lại khi hết snooze hoặc dữ liệu liên quan thay đổi đáng kể.

## 9. Vị trí triển khai đề xuất

Giữ UI TypeScript, desktop/native và gateway Rust theo [kiến trúc](../ARCHITECTURE.md). Web online hiện có ngoại lệ TypeScript Worker, vì vậy cần parity thay vì chỉ viết Rust rồi bỏ qua Worker:

- `redmine-core`: hàm tính điểm/luật thuần trên snapshot chuẩn hóa, không gọi mạng và không phụ thuộc thời gian hệ thống ngầm định.
- `redmine-client`: đọc, chuẩn hóa, kiểm tra quyền và độ đầy đủ nguồn Redmine cho gateway/native.
- Worker: adapter và engine TypeScript tương đương theo cùng đặc tả và fixture JSON. Có thể đánh giá WASM sau, không đưa thêm toolchain vào phạm vi đề xuất này.
- Contract mới được định nghĩa khi triển khai, sinh TypeScript theo quy trình repo; UI web/desktop dùng cùng transport interface.
- Timer/ledger là phần mở rộng riêng, không giả định existing `TimeLogInput` đã chứa source allocation hoặc idempotency.

Cache tách user/session/project; invalidate sau sửa issue, dependency, sub-task hoặc time entry. Đề xuất TTL đọc 5 phút; luôn hiện thời điểm dữ liệu, refresh trước mutation và tại ngày mới trong timezone cấu hình. Permission và field bắt buộc lấy từ upstream, không dựa vào cache để cấp quyền.

Sắp hạng N issue và M quan hệ: chuẩn hóa/duyệt graph `O(N+M)`, sort `O(N log N)`; kiểm tra chu trình DFS với tập visited. Xử lý interval timer bằng sort `O(T log T)`. So trùng tiêu đề chỉ trong tập child của một parent; source/template ID cho lookup trực tiếp. Fetch theo trang và batch có giới hạn concurrency, không GET detail từng issue không giới hạn. Khi bị rate limit hoặc thiếu trang thì giữ cờ partial thay vì báo điểm đã đầy đủ.

## 10. Kiểm chứng khi triển khai và hiệu chỉnh

Fixture chung cho Rust/Worker phải kiểm tra cùng kết quả và mã lý do:

| Trường hợp | Kết quả cần có |
| --- | --- |
| Ví dụ A, B | 73.8 và 36.5; cùng thuật toán làm tròn |
| Thiếu priority ở A | Khoảng 55.0–80.0, coverage 75% |
| Unknown và absent | Không deadline đã xác nhận có D=0; lỗi đọc deadline tạo khoảng |
| Boundary | D ở 0/1/2/3/5/6/10/11 ngày; S ở 0/5 ngày; E ở tỷ lệ 0.8/1/1.2 |
| Quyền và trạng thái | Không chấm issue đóng; unknown status không thành mở; không lộ dependency ẩn |
| Graph | Relation đảo chiều, vòng lặp, duplicate edge, cha/con không bị đếm thành blocker |
| Ngày và lịch | Date-only, timezone, DST, cuối tuần/ngày nghỉ, start=due, due trước start |
| Dữ liệu lỗi | Estimate 0/âm/NaN, progress ngoài 0–100, ID trùng, thiếu trang |
| Tách việc | Con đã tồn tại, template không phù hợp, không quyền parent, custom field bắt buộc |
| Timer/log | Chồng phiên, qua nửa đêm, pause, entry chưa đối chiếu, timeout không retry, đa tab |
| Tính đơn điệu | Các tín hiệu khác cố định: deadline gần hơn/P cao hơn không làm giảm điểm |
| Tái lập | Cùng snapshot/config/as_of trả cùng điểm, thứ tự và fingerprint trên hai runtime |

Giá trị không hợp lệ không được clamp để che lỗi nguồn: đánh dấu tín hiệu unknown, phát cảnh báo và bỏ các luật phụ thuộc field lỗi. Chỉ clamp những đại lượng được định nghĩa có thể vượt thang như overdue/ratio sau validation.

Giai đoạn đầu chỉ hiển thị gợi ý, không tự ghi. Theo dõi tỷ lệ user chấp nhận/sửa/bỏ qua, số gợi ý trùng và số lỗi đối chiếu giờ. Thu phản hồi chủ động về thứ tự ưu tiên, review các cặp issue bị xếp sai rồi điều chỉnh trọng số/ngưỡng có version và changelog; không dùng model để tự học hoặc tự đánh giá. Không tối ưu số lượng log time hoặc số sub-task như thước đo thành công.

## 11. Phạm vi đã bàn giao

Thiết kế đã chốt công thức đề xuất, cách giải thích và các điều kiện dữ liệu. Chưa có engine, UI, timer, API mới, fixture tự động hay xác minh schema/quyền production. Các ngưỡng và mapping phải được review trước triển khai; [handoff SCORE-01](../handoffs/SCORE-01-codex.md) ghi bằng chứng kiểm tra tài liệu.
