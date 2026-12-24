use super::calendar::{csrf_token, parse_fields, validate_fields, validation_error};
use super::*;
use redmine_core::*;
use serde::Deserialize;

const TRACKER: &str = "issue[tracker_id]";
const PARENT: &str = "issue[parent_issue_id]";

#[derive(Deserialize)]
struct TaskEnvelope {
    issue: ExplorerTask,
}

struct NewSubtask {
    form: SubtaskForm,
    token: Zeroizing<String>,
}

impl RedmineSession {
    /// Without a tracker, Redmine picks the project's first one.
    pub async fn subtask_form(
        &self,
        parent: u32,
        tracker: Option<u32>,
    ) -> Result<SubtaskForm, ApiError> {
        Ok(self.new_subtask(parent, tracker).await?.form)
    }

    async fn new_subtask(&self, parent: u32, tracker: Option<u32>) -> Result<NewSubtask, ApiError> {
        let parent = self.issue(parent).await?;
        let mut target = self.endpoint(&format!("projects/{}/issues/new", parent.project.id));
        target
            .query_pairs_mut()
            .append_pair(PARENT, &parent.id.to_string());
        if let Some(tracker) = tracker {
            target
                .query_pairs_mut()
                .append_pair(TRACKER, &tracker.to_string());
        }
        let response = self.get(target).await?;
        let body = self.authenticated_body(response).await?;
        parse_new_subtask(&body, parent)
    }

    /// Sent once and never retried: a repeated request would create a second issue.
    pub async fn create_subtask(
        &self,
        parent: u32,
        input: &SubtaskInput,
    ) -> Result<SubtaskSave, ApiError> {
        let NewSubtask { form, token } = self.new_subtask(parent, Some(input.tracker_id)).await?;
        if form.tracker_id != input.tracker_id {
            return Err(business_error(
                ErrorCode::ValidationFailed,
                "Tracker này không dùng được trong dự án.",
            ));
        }
        // Redmine silently drops a parent it does not accept and creates a top-level issue.
        if !form.parent_allowed {
            return Err(business_error(
                ErrorCode::ValidationFailed,
                "Tracker này không cho phép đặt issue cha. Hãy chọn tracker khác.",
            ));
        }
        validate_fields(&input.changes, &form.fields)?;
        let mut params = vec![
            ("authenticity_token".to_owned(), token.to_string()),
            (TRACKER.to_owned(), input.tracker_id.to_string()),
            (PARENT.to_owned(), parent.to_string()),
        ];
        for field in &form.fields {
            let values = input
                .changes
                .iter()
                .find(|change| change.key == field.key)
                .map_or(&field.values, |change| &change.values);
            if field.required && values.iter().all(|value| value.trim().is_empty()) {
                return Err(business_error(
                    ErrorCode::ValidationFailed,
                    "Vui lòng điền đủ các trường bắt buộc.",
                ));
            }
            if values.is_empty() {
                params.push((field.key.clone(), String::new()));
            }
            params.extend(
                values
                    .iter()
                    .map(|value| (field.key.clone(), value.clone())),
            );
        }
        let project = form.parent.project.id;
        let endpoint = self.endpoint(&format!("projects/{project}/issues"));
        let response = self
            .client
            .post(endpoint.clone())
            .header(
                reqwest::header::REFERER,
                self.endpoint(&format!("projects/{project}/issues/new"))
                    .as_str(),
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
        let status = response.status();
        if !status.is_redirection() {
            if status == StatusCode::UNPROCESSABLE_ENTITY || status.is_success() {
                let body = read_body(response).await?;
                if has_login_form(&body) {
                    return Err(ApiError::new(ErrorCode::SessionExpired));
                }
                // Redmine shows its form again, with HTTP 200 or 422, when validation fails.
                return Err(validation_error(&body));
            }
            check_status(status)?;
            return Err(ApiError::new(ErrorCode::UnexpectedResponse));
        }
        let target = self.redirect_target(&endpoint, &response)?;
        let path = target.path().trim_end_matches('/');
        if path == "/login" {
            return Err(ApiError::new(ErrorCode::SessionExpired));
        }
        let id: u32 = path
            .strip_prefix("/issues/")
            .and_then(|id| id.parse().ok())
            .ok_or_else(|| ApiError::new(ErrorCode::UnexpectedResponse))?;
        let task = self
            .json::<TaskEnvelope>(self.endpoint(&format!("issues/{id}.json")))
            .await
            .ok()
            .map(|result| result.issue)
            .filter(|task| task.id == id);
        Ok(SubtaskSave { id, task })
    }
}

fn parse_new_subtask(body: &str, parent: Issue) -> Result<NewSubtask, ApiError> {
    let doc = Html::parse_document(body);
    let form = doc
        .select(&selector("form#issue-form"))
        .next()
        .ok_or_else(|| {
            business_error(
                ErrorCode::PermissionDenied,
                "Bạn không có quyền tạo issue trong dự án này.",
            )
        })?;
    let token = csrf_token(form)?;
    let mut fields = parse_fields(&doc, form, true);
    let tracker = fields
        .iter()
        .position(|field| field.key == TRACKER)
        .map(|index| fields.remove(index))
        .ok_or_else(|| ApiError::new(ErrorCode::UnexpectedResponse))?;
    let tracker_id = tracker
        .values
        .first()
        .and_then(|value| value.parse().ok())
        .ok_or_else(|| ApiError::new(ErrorCode::UnexpectedResponse))?;
    let parent_allowed = form
        .select(&selector("input[name='issue[parent_issue_id]']"))
        .any(|node| {
            node.value().attr("disabled").is_none() && node.value().attr("readonly").is_none()
        });
    Ok(NewSubtask {
        form: SubtaskForm {
            parent,
            parent_allowed,
            tracker_id,
            trackers: tracker.options,
            fields,
        },
        token,
    })
}

#[cfg(test)]
mod tests;
