use super::*;
use redmine_core::*;
use serde::{Deserialize, de::DeserializeOwned};
use std::collections::HashSet;

struct Editable {
    editor: IssueEditor,
    token: Zeroizing<String>,
}

#[derive(Deserialize)]
pub(super) struct EntriesPage {
    pub(super) time_entries: Vec<TimeEntry>,
    pub(super) total_count: usize,
    pub(super) offset: usize,
}
#[derive(Deserialize)]
struct EntryEnvelope {
    time_entry: TimeEntry,
}
#[derive(Deserialize)]
struct JsonErrors {
    errors: Vec<String>,
}
#[derive(Deserialize)]
struct IssueEnvelope {
    issue: Issue,
}

impl RedmineSession {
    pub(super) async fn authenticated_body(&self, response: Response) -> Result<String, ApiError> {
        if response.url().path().trim_end_matches('/') == "/login" {
            return Err(ApiError::new(ErrorCode::SessionExpired));
        }
        check_status(response.status())?;
        let body = read_body(response).await?;
        if has_login_form(&body) {
            return Err(ApiError::new(ErrorCode::SessionExpired));
        }
        Ok(body)
    }

    /// Reads the signed-in user's own key from Redmine. Concurrent callers share one read;
    /// `rejected` forces a fresh read unless another caller already replaced that key.
    async fn api_key(&self, rejected: Option<&str>) -> Result<Zeroizing<String>, ApiError> {
        let mut cached = self.api_key.lock().await;
        if let Some(key) = cached.as_ref()
            && rejected != Some(key.as_str())
        {
            return Ok(key.clone());
        }
        *cached = None;
        let response = self.get(self.endpoint("my/api_key")).await?;
        if response.status() == StatusCode::NOT_FOUND {
            return Err(api_unavailable());
        }
        let body = Zeroizing::new(self.authenticated_body(response).await?);
        let key = parse_api_key(&body).ok_or_else(api_unavailable)?;
        *cached = Some(key.clone());
        Ok(key)
    }

    pub(super) async fn json<T: DeserializeOwned>(&self, target: Url) -> Result<T, ApiError> {
        let mut key = self.api_key(None).await?;
        let mut response = self
            .get_with_key(target.clone(), Some(key.as_str()))
            .await?;
        if response.status() == StatusCode::UNAUTHORIZED {
            // The key may have been reset in Redmine: read it again and retry this GET once.
            key = self.api_key(Some(key.as_str())).await?;
            response = self.get_with_key(target, Some(key.as_str())).await?;
            if response.status() == StatusCode::UNAUTHORIZED {
                // The web session is still valid here, so do not report it as expired.
                return Err(api_unavailable());
            }
        }
        if response.url().path().trim_end_matches('/') == "/login" {
            return Err(ApiError::new(ErrorCode::SessionExpired));
        }
        if response.status() == StatusCode::UNPROCESSABLE_ENTITY {
            return Err(json_error(&read_body(response).await?));
        }
        check_status(response.status())?;
        let body = read_limited(response, MAX_JSON).await?;
        serde_json::from_str(&body).map_err(|_| ApiError::new(ErrorCode::UnexpectedResponse))
    }

    pub async fn calendar_month(&self, month: &str) -> Result<CalendarMonth, ApiError> {
        let (from, to) = month_range(month)?;
        let user = self.profile().await?.id;
        let mut entries = Vec::new();
        let mut seen = HashSet::new();
        let mut offset = 0usize;
        loop {
            let mut target = self.endpoint("time_entries.json");
            target.query_pairs_mut().extend_pairs([
                ("user_id", user.to_string()),
                ("from", from.clone()),
                ("to", to.clone()),
                ("limit", "100".into()),
                ("offset", offset.to_string()),
                ("sort", "spent_on:asc,id:asc".into()),
            ]);
            let page: EntriesPage = self.json(target).await?;
            let count = page.time_entries.len();
            if page.offset != offset || (count == 0 && offset < page.total_count) {
                return Err(ApiError::new(ErrorCode::UnexpectedResponse));
            }
            for entry in page.time_entries {
                if entry.user.id == user
                    && entry.spent_on >= from
                    && entry.spent_on <= to
                    && seen.insert(entry.id)
                {
                    if !entry.hours.is_finite() || entry.hours < 0.0 {
                        return Err(ApiError::new(ErrorCode::UnexpectedResponse));
                    }
                    entries.push(entry);
                }
            }
            offset += count;
            if offset >= page.total_count {
                break;
            }
            if offset >= 100_000 {
                return Err(business_error(
                    ErrorCode::UnexpectedResponse,
                    "Tháng có quá nhiều time log; không thể tải đủ dữ liệu.",
                ));
            }
        }
        Ok(CalendarMonth {
            month: month.into(),
            entries,
        })
    }

    pub async fn issue(&self, id: u32) -> Result<Issue, ApiError> {
        if id == 0 {
            return Err(business_error(
                ErrorCode::InvalidInput,
                "Mã issue không hợp lệ.",
            ));
        }
        let result: IssueEnvelope = self
            .json(self.endpoint(&format!("issues/{id}.json")))
            .await?;
        if result.issue.id != id {
            return Err(ApiError::new(ErrorCode::UnexpectedResponse));
        }
        Ok(result.issue)
    }

    /// The form lists only activities enabled for this issue's project and checks permission.
    pub async fn time_log_form(&self, id: u32) -> Result<TimeLogForm, ApiError> {
        let response = self
            .get(self.endpoint(&format!("issues/{id}/time_entries/new")))
            .await?;
        if response.status() == StatusCode::FORBIDDEN {
            return Err(business_error(
                ErrorCode::PermissionDenied,
                "Bạn không có quyền log time cho issue này, hoặc dự án chưa bật Time tracking.",
            ));
        }
        parse_time_log_form(&self.authenticated_body(response).await?)
    }

    pub async fn log_time(&self, id: u32, input: &TimeLogInput) -> Result<TimeLogSave, ApiError> {
        validate_time_log(input)?;
        if id == 0 {
            return Err(business_error(
                ErrorCode::InvalidInput,
                "Mã issue không hợp lệ.",
            ));
        }
        let mut key = self.api_key(None).await?;
        let mut response = self.post_time_log(id, input, &key).await?;
        if response.status() == StatusCode::UNAUTHORIZED {
            // 401 is decided before anything is saved, so one retry cannot duplicate the log.
            // No other outcome is retried.
            key = self.api_key(Some(key.as_str())).await?;
            response = self.post_time_log(id, input, &key).await?;
        }
        match response.status() {
            StatusCode::CREATED => {
                let entry = read_body(response)
                    .await
                    .ok()
                    .and_then(|body| serde_json::from_str::<EntryEnvelope>(&body).ok())
                    .map(|result| result.time_entry);
                Ok(TimeLogSave { entry })
            }
            StatusCode::UNAUTHORIZED => Err(api_unavailable()),
            StatusCode::UNPROCESSABLE_ENTITY => {
                let message = serde_json::from_str::<JsonErrors>(&read_body(response).await?)
                    .map(|body| body.errors.join("; "))
                    .unwrap_or_default();
                Err(business_error(
                    ErrorCode::ValidationFailed,
                    &if message.is_empty() {
                        "Redmine không chấp nhận time log này.".to_owned()
                    } else {
                        message.chars().take(1500).collect()
                    },
                ))
            }
            status => {
                check_status(status)?;
                Err(ApiError::new(ErrorCode::UnexpectedResponse))
            }
        }
    }

    async fn post_time_log(
        &self,
        id: u32,
        input: &TimeLogInput,
        key: &str,
    ) -> Result<Response, ApiError> {
        let mut key = reqwest::header::HeaderValue::from_str(key)
            .map_err(|_| ApiError::new(ErrorCode::UnexpectedResponse))?;
        key.set_sensitive(true);
        self.client
            .post(self.endpoint("time_entries.json"))
            .header("X-Redmine-API-Key", key)
            .json(&serde_json::json!({ "time_entry": {
                "issue_id": id,
                "spent_on": input.spent_on,
                "hours": input.hours,
                "activity_id": input.activity_id,
                "comments": input.comments.trim(),
            }}))
            .send()
            .await
            .map_err(network_error)
    }

    async fn editable(&self, id: u32) -> Result<Editable, ApiError> {
        let issue = self.issue(id).await?;
        let response = self
            .get(self.endpoint(&format!("issues/{id}/edit")))
            .await?;
        let body = self.authenticated_body(response).await?;
        parse_editor(&body, issue)
    }

    pub async fn issue_editor(&self, id: u32) -> Result<IssueEditor, ApiError> {
        Ok(self.editable(id).await?.editor)
    }

    pub async fn update_issue(&self, id: u32, input: &IssueUpdate) -> Result<IssueSave, ApiError> {
        let editable = self.editable(id).await?;
        self.save_editable(id, input, editable).await
    }

    async fn save_editable(
        &self,
        id: u32,
        input: &IssueUpdate,
        editable: Editable,
    ) -> Result<IssueSave, ApiError> {
        validate_changes(input, &editable.editor)?;
        let mut params = vec![
            ("_method".into(), "put".into()),
            ("authenticity_token".into(), editable.token.to_string()),
            ("issue[lock_version]".into(), input.lock_version.clone()),
        ];
        for change in &input.changes {
            if change.values.is_empty() {
                params.push((change.key.clone(), String::new()));
            }
            for value in &change.values {
                params.push((change.key.clone(), value.clone()));
            }
        }
        let endpoint = self.endpoint(&format!("issues/{id}"));
        let response = self
            .client
            .post(endpoint.clone())
            .header(
                reqwest::header::REFERER,
                self.endpoint(&format!("issues/{id}/edit")).as_str(),
            )
            .header(
                reqwest::header::ORIGIN,
                self.base.origin().ascii_serialization(),
            )
            .form(&params)
            .send()
            .await
            .map_err(network_error)?;
        // Clear the CSRF-bearing form before reading any response.
        use zeroize::Zeroize;
        for (_, value) in &mut params {
            value.zeroize();
        }
        if response.status() == StatusCode::CONFLICT {
            return Err(ApiError::new(ErrorCode::Conflict));
        }
        if response.status().is_redirection() {
            let target = self.redirect_target(&endpoint, &response)?;
            if target.path().trim_end_matches('/') == "/login" {
                return Err(ApiError::new(ErrorCode::SessionExpired));
            }
            if target.path().trim_end_matches('/') != format!("/issues/{id}") {
                return Err(ApiError::new(ErrorCode::UnexpectedResponse));
            }
        } else {
            let status = response.status();
            if status == StatusCode::UNPROCESSABLE_ENTITY || status.is_success() {
                let body = read_body(response).await?;
                if has_login_form(&body) {
                    return Err(ApiError::new(ErrorCode::SessionExpired));
                }
                // An HTML update re-renders its form on validation failure, including HTTP 200.
                return Err(validation_error(&body));
            }
            check_status(status)?;
        }
        match self.issue(id).await {
            Ok(issue) => Ok(IssueSave {
                issue: Some(issue),
                refresh_required: false,
            }),
            Err(_) => Ok(IssueSave {
                issue: None,
                refresh_required: true,
            }),
        }
    }

    pub async fn complete_issue(&self, id: u32) -> Result<CompletionResult, ApiError> {
        let detail = self.issue(id).await?;
        if complete(&detail) {
            return Ok(CompletionResult {
                issue: Some(detail),
                updated: false,
                warning: None,
            });
        }
        let editable = self.editable(id).await?;
        let issue = &editable.editor.issue;
        let mut changes = Vec::new();
        if !completion_status(&issue.status.name) {
            let status = editable
                .editor
                .fields
                .iter()
                .find(|f| f.key == "issue[status_id]");
            let target = status
                .and_then(|field| {
                    ["done", "resolved"].into_iter().find_map(|name| {
                        field
                            .options
                            .iter()
                            .find(|o| o.label.trim().eq_ignore_ascii_case(name))
                    })
                })
                .ok_or_else(|| {
                    business_error(
                        ErrorCode::ValidationFailed,
                        "Workflow của issue không cho phép chuyển sang Done/Resolved.",
                    )
                })?;
            changes.push(FieldChange {
                key: "issue[status_id]".into(),
                values: vec![target.value.clone()],
            });
        }
        if issue.done_ratio != 100 {
            changes.push(FieldChange {
                key: "issue[done_ratio]".into(),
                values: vec!["100".into()],
            });
        }
        if changes.is_empty() {
            return Ok(CompletionResult {
                issue: Some(issue.clone()),
                updated: false,
                warning: None,
            });
        }
        let input = IssueUpdate {
            lock_version: editable.editor.lock_version.clone(),
            changes,
        };
        let saved = self.save_editable(id, &input, editable).await?;
        let warning = match &saved.issue {
            Some(issue) if complete(issue) => None,
            Some(_) => Some("Đã gửi cập nhật nhưng trạng thái/progress trả về chưa là Done/Resolved và 100%.".into()),
            None => Some("Đã lưu nhưng chưa tải lại được issue. Tải lại để xác minh trước khi thao tác tiếp.".into()),
        };
        Ok(CompletionResult {
            issue: saved.issue,
            updated: true,
            warning,
        })
    }
}

fn api_unavailable() -> ApiError {
    business_error(
        ErrorCode::PermissionDenied,
        "Redmine chưa cho tài khoản này dùng REST API. Mở Redmine gốc, vào Tài khoản của tôi để kiểm tra API access key.",
    )
}

fn parse_api_key(html: &str) -> Option<Zeroizing<String>> {
    Html::parse_document(html)
        .select(&selector("pre"))
        .map(|node| Zeroizing::new(node.text().collect::<String>().trim().to_owned()))
        .find(|key| key.len() >= 20 && key.bytes().all(|c| c.is_ascii_alphanumeric()))
}

fn parse_time_log_form(html: &str) -> Result<TimeLogForm, ApiError> {
    let doc = Html::parse_document(html);
    let select = doc
        .select(&selector("select[name='time_entry[activity_id]']"))
        .next()
        .ok_or_else(|| ApiError::new(ErrorCode::UnexpectedResponse))?;
    let mut default_activity = None;
    let mut activities = Vec::new();
    for option in select.select(&selector("option")) {
        let value = option.value().attr("value").unwrap_or_default();
        if value.parse::<u32>().is_err() {
            continue; // "Please select"
        }
        if option.value().attr("selected").is_some() {
            default_activity = Some(value.to_owned());
        }
        activities.push(FieldOption {
            value: value.to_owned(),
            label: option.text().collect::<String>().trim().to_owned(),
        });
    }
    if activities.is_empty() {
        return Err(business_error(
            ErrorCode::ValidationFailed,
            "Dự án chưa có hoạt động nào để log time.",
        ));
    }
    Ok(TimeLogForm {
        activities,
        default_activity,
    })
}

fn completion_status(name: &str) -> bool {
    ["done", "resolved"]
        .iter()
        .any(|s| name.trim().eq_ignore_ascii_case(s))
}
fn complete(issue: &Issue) -> bool {
    completion_status(&issue.status.name) && issue.done_ratio == 100
}

fn supported_key(key: &str) -> bool {
    [
        "subject",
        "description",
        "status_id",
        "done_ratio",
        "assigned_to_id",
        "priority_id",
        "start_date",
        "due_date",
        "estimated_hours",
        "notes",
        "category_id",
        "fixed_version_id",
    ]
    .iter()
    .any(|field| key == format!("issue[{field}]"))
        || key
            .strip_prefix("issue[custom_field_values][")
            .and_then(|rest| rest.strip_suffix("][]").or_else(|| rest.strip_suffix(']')))
            .is_some_and(|id| !id.is_empty() && id.bytes().all(|c| c.is_ascii_digit()))
}

pub(super) fn csrf_token(form: scraper::ElementRef) -> Result<Zeroizing<String>, ApiError> {
    form.select(&selector("input[name='authenticity_token']"))
        .next()
        .and_then(|n| n.value().attr("value"))
        .filter(|s| !s.is_empty())
        .map(|s| Zeroizing::new(s.into()))
        .ok_or_else(|| ApiError::new(ErrorCode::UnexpectedResponse))
}

/// `creating` also reads the tracker and the required marks of Redmine's new issue form.
pub(super) fn parse_fields(
    doc: &Html,
    form: scraper::ElementRef,
    creating: bool,
) -> Vec<IssueField> {
    let mut fields = Vec::new();
    for node in form.select(&selector("input[name], select[name], textarea[name]")) {
        let attr = node.value();
        let key = attr.attr("name").unwrap_or_default();
        if !(supported_key(key) || creating && key == "issue[tracker_id]")
            || attr.attr("disabled").is_some()
            || attr.attr("readonly").is_some()
            || node
                .ancestors()
                .filter_map(scraper::ElementRef::wrap)
                .any(|p| p.value().name() == "fieldset" && p.value().attr("disabled").is_some())
        {
            continue;
        }
        let node_type = attr.attr("type").unwrap_or("text");
        if attr.name() == "input"
            && !["text", "date", "number", "url", "email"].contains(&node_type)
        {
            continue;
        }
        let id = attr.attr("id").unwrap_or_default();
        let label_node = doc
            .select(&selector("label[for]"))
            .find(|n| n.value().attr("for") == Some(id));
        // Redmine marks required fields only in the label.
        let marked = creating
            && (key == "issue[subject]"
                || label_node.is_some_and(|n| n.select(&selector(".required")).next().is_some()));
        let label = label_node
            .map(|n| {
                n.text()
                    .collect::<String>()
                    .trim()
                    .trim_end_matches('*')
                    .trim()
                    .to_string()
            })
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| {
                match key {
                    "issue[subject]" => "Tiêu đề",
                    "issue[description]" => "Mô tả",
                    "issue[status_id]" => "Status",
                    "issue[done_ratio]" => "Progress",
                    "issue[assigned_to_id]" => "Người phụ trách",
                    "issue[priority_id]" => "Ưu tiên",
                    "issue[start_date]" => "Ngày bắt đầu",
                    "issue[due_date]" => "Hạn hoàn thành",
                    "issue[estimated_hours]" => "Giờ dự kiến",
                    "issue[notes]" => "Ghi chú",
                    "issue[category_id]" => "Danh mục",
                    "issue[fixed_version_id]" => "Phiên bản",
                    _ => "Trường tùy chỉnh",
                }
                .to_owned()
            });
        let kind = if attr.name() == "select" {
            "select"
        } else if attr.name() == "textarea" {
            "textarea"
        } else {
            node_type
        };
        let options: Vec<FieldOption> = node
            .select(&selector("option"))
            .filter(|n| n.value().attr("disabled").is_none())
            .map(|n| FieldOption {
                value: n
                    .value()
                    .attr("value")
                    .map(str::to_owned)
                    .unwrap_or_else(|| n.text().collect()),
                label: n.text().collect::<String>().trim().into(),
            })
            .collect();
        let multiple = attr.attr("multiple").is_some();
        let values = if kind == "select" {
            let mut selected: Vec<String> = node
                .select(&selector("option[selected]"))
                .map(|n| n.value().attr("value").unwrap_or_default().to_owned())
                .collect();
            if selected.is_empty()
                && !multiple
                && let Some(first) = options.first()
            {
                selected.push(first.value.clone());
            }
            selected
        } else if kind == "textarea" {
            vec![node.text().collect()]
        } else {
            vec![attr.attr("value").unwrap_or_default().into()]
        };
        fields.push(IssueField {
            key: key.into(),
            label,
            kind: kind.into(),
            required: marked
                || attr.attr("required").is_some()
                || attr.classes().any(|c| c == "required"),
            multiple,
            values,
            options,
        });
    }
    fields
}

fn parse_editor(body: &str, issue: Issue) -> Result<Editable, ApiError> {
    let doc = Html::parse_document(body);
    let form = doc
        .select(&selector("form#issue-form"))
        .next()
        .ok_or_else(|| {
            business_error(
                ErrorCode::PermissionDenied,
                "Bạn không có quyền sửa issue này.",
            )
        })?;
    let token = csrf_token(form)?;
    let lock = form
        .select(&selector("input[name='issue[lock_version]']"))
        .next()
        .and_then(|n| n.value().attr("value"))
        .ok_or_else(|| ApiError::new(ErrorCode::UnexpectedResponse))?;
    let fields = parse_fields(&doc, form, false);
    if fields.is_empty() {
        return Err(ApiError::new(ErrorCode::PermissionDenied));
    }
    Ok(Editable {
        editor: IssueEditor {
            issue,
            lock_version: lock.into(),
            fields,
        },
        token,
    })
}

fn validate_changes(input: &IssueUpdate, editor: &IssueEditor) -> Result<(), ApiError> {
    if input.lock_version != editor.lock_version {
        return Err(ApiError::new(ErrorCode::Conflict));
    }
    if input.changes.is_empty() || input.changes.len() > 100 {
        return Err(business_error(
            ErrorCode::InvalidInput,
            "Chọn từ 1 đến 100 trường để cập nhật issue.",
        ));
    }
    validate_fields(&input.changes, &editor.fields)
}

pub(super) fn validate_fields(
    changes: &[FieldChange],
    fields: &[IssueField],
) -> Result<(), ApiError> {
    let mut seen = HashSet::new();
    for change in changes {
        let field = fields.iter().find(|f| f.key == change.key).ok_or_else(|| {
            business_error(
                ErrorCode::ValidationFailed,
                "Trường cần cập nhật không được phép sửa trong workflow hiện tại.",
            )
        })?;
        if !seen.insert(&change.key)
            || change.values.len() > 100
            || (!field.multiple && change.values.len() != 1)
            || change.values.iter().any(|v| v.len() > 32_000)
        {
            return Err(business_error(
                ErrorCode::InvalidInput,
                "Giá trị trường issue không hợp lệ hoặc vượt giới hạn.",
            ));
        }
        if field.required
            && (change.values.is_empty() || change.values.iter().all(|v| v.trim().is_empty()))
        {
            return Err(ApiError::new(ErrorCode::ValidationFailed));
        }
        if field.kind == "select"
            && change
                .values
                .iter()
                .any(|v| !field.options.iter().any(|o| &o.value == v))
        {
            return Err(business_error(
                ErrorCode::ValidationFailed,
                "Giá trị không thuộc các lựa chọn được workflow cho phép.",
            ));
        }
        if change.key == "issue[done_ratio]"
            && change
                .values
                .iter()
                .any(|v| v.parse::<u8>().map_or(true, |n| n > 100))
        {
            return Err(ApiError::new(ErrorCode::ValidationFailed));
        }
    }
    Ok(())
}

/// Redmine explains a rejected API request as {"errors": ["..."]}.
fn json_error(body: &str) -> ApiError {
    #[derive(Deserialize)]
    struct Errors {
        errors: Vec<String>,
    }
    match serde_json::from_str::<Errors>(body) {
        Ok(Errors { errors }) if !errors.is_empty() => business_error(
            ErrorCode::ValidationFailed,
            &errors.join("; ").chars().take(1500).collect::<String>(),
        ),
        _ => ApiError::new(ErrorCode::ValidationFailed),
    }
}

pub(super) fn validation_error(body: &str) -> ApiError {
    let doc = Html::parse_document(body);
    let message = doc
        .select(&selector("#errorExplanation li, #flash_error"))
        .map(|n| n.text().collect::<String>())
        .collect::<Vec<_>>()
        .join("; ");
    if message.is_empty() {
        ApiError::new(ErrorCode::ValidationFailed)
    } else {
        business_error(
            ErrorCode::ValidationFailed,
            &message.chars().take(1500).collect::<String>(),
        )
    }
}

#[cfg(test)]
mod tests;
