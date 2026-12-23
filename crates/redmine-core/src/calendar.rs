use crate::{ApiError, ErrorCode};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct NamedId {
    pub id: u32,
    pub name: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct Issue {
    pub id: u32,
    pub subject: String,
    pub project: NamedId,
    pub tracker: NamedId,
    pub status: NamedId,
    pub done_ratio: u8,
    pub assigned_to: Option<NamedId>,
    pub priority: Option<NamedId>,
    pub start_date: Option<String>,
    pub due_date: Option<String>,
    pub description: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct TimeEntry {
    pub id: u32,
    pub project: NamedId,
    pub issue: Option<TimeIssue>,
    pub user: NamedId,
    pub hours: f64,
    #[serde(deserialize_with = "null_as_empty")]
    pub comments: String,
    pub spent_on: String,
    pub activity: Option<NamedId>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct TimeIssue {
    pub id: u32,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct CalendarMonth {
    pub month: String,
    pub entries: Vec<TimeEntry>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct TimeLogForm {
    pub activities: Vec<FieldOption>,
    pub default_activity: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TimeLogInput {
    pub spent_on: String,
    pub hours: f64,
    pub activity_id: u32,
    pub comments: String,
}

/// `entry` is null when Redmine saved the log but its reply could not be read.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct TimeLogSave {
    pub entry: Option<TimeEntry>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct FieldOption {
    pub value: String,
    pub label: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct IssueField {
    pub key: String,
    pub label: String,
    pub kind: String,
    pub required: bool,
    pub multiple: bool,
    pub values: Vec<String>,
    pub options: Vec<FieldOption>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct IssueEditor {
    pub issue: Issue,
    pub lock_version: String,
    pub fields: Vec<IssueField>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(deny_unknown_fields)]
pub struct FieldChange {
    pub key: String,
    pub values: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct IssueUpdate {
    pub lock_version: String,
    pub changes: Vec<FieldChange>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct IssueSave {
    pub issue: Option<Issue>,
    pub refresh_required: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct CompletionResult {
    pub issue: Option<Issue>,
    pub updated: bool,
    pub warning: Option<String>,
}

// Redmine returns null for a time entry saved without a comment.
fn null_as_empty<'de, D: serde::Deserializer<'de>>(input: D) -> Result<String, D::Error> {
    Ok(Option::<String>::deserialize(input)?.unwrap_or_default())
}

pub fn business_error(code: ErrorCode, message: &str) -> ApiError {
    ApiError {
        code,
        message: message.into(),
    }
}

pub fn validate_time_log(input: &TimeLogInput) -> Result<(), ApiError> {
    let invalid = |message| business_error(ErrorCode::InvalidInput, message);
    let valid_date = input.spent_on.is_ascii()
        && input.spent_on.len() == 10
        && input.spent_on.as_bytes()[7] == b'-'
        && input.spent_on.as_bytes()[8..]
            .iter()
            .all(u8::is_ascii_digit)
        && month_range(&input.spent_on[..7])
            .is_ok_and(|(first, last)| (first..=last).contains(&input.spent_on));
    if !valid_date {
        return Err(invalid("Ngày log time không hợp lệ."));
    }
    if !input.hours.is_finite() || input.hours <= 0.0 || input.hours > 24.0 {
        return Err(invalid("Số giờ phải lớn hơn 0 và không quá 24."));
    }
    if input.activity_id == 0 {
        return Err(invalid("Vui lòng chọn hoạt động."));
    }
    if input.comments.chars().count() > 1024 {
        return Err(invalid("Ghi chú tối đa 1024 ký tự."));
    }
    Ok(())
}

pub fn month_range(month: &str) -> Result<(String, String), ApiError> {
    let invalid = || {
        business_error(
            ErrorCode::InvalidInput,
            "Tháng phải có định dạng YYYY-MM (1900–9999).",
        )
    };
    if !month.is_ascii()
        || month.len() != 7
        || month.as_bytes()[4] != b'-'
        || !month
            .bytes()
            .enumerate()
            .all(|(i, c)| i == 4 || c.is_ascii_digit())
    {
        return Err(invalid());
    }
    let year: u32 = month[..4].parse().map_err(|_| invalid())?;
    let m: u32 = month[5..].parse().map_err(|_| invalid())?;
    if !(1900..=9999).contains(&year) || !(1..=12).contains(&m) {
        return Err(invalid());
    }
    let days = match m {
        4 | 6 | 9 | 11 => 30,
        2 if year.is_multiple_of(400) || (year.is_multiple_of(4) && !year.is_multiple_of(100)) => {
            29
        }
        2 => 28,
        _ => 31,
    };
    Ok((format!("{month}-01"), format!("{month}-{days}")))
}
