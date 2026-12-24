use crate::{ApiError, ErrorCode, FieldOption, business_error, valid_date};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use ts_rs::TS;

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct ReportFilter {
    pub key: String,
    pub label: String,
    // Redmine's filter type, such as list, date_past, text or tree.
    pub kind: String,
    // The choices are loaded separately when the filter is used.
    pub remote: bool,
    pub options: Vec<FieldOption>,
}

/// What Redmine offers this account in its spent time report.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct ReportOptions {
    pub columns: Vec<FieldOption>,
    pub criteria: Vec<FieldOption>,
    pub filters: Vec<ReportFilter>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(deny_unknown_fields)]
pub struct ReportCondition {
    pub key: String,
    pub operator: String,
    pub values: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(deny_unknown_fields)]
pub struct ReportQuery {
    pub columns: String,
    pub criterion: String,
    pub filters: Vec<ReportCondition>,
}

/// Hours stay as Redmine formats them ("7:30" or "7.50"); an empty text means none.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct ReportRow {
    pub name: String,
    pub hours: Vec<String>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, TS)]
pub struct TimeReport {
    pub headers: Vec<String>,
    pub rows: Vec<ReportRow>,
    pub totals: Vec<String>,
}

/// Redmine field names such as `user_id`, `issue.tracker_id` or `cf_12`.
pub fn valid_report_key(key: &str) -> bool {
    (1..=100).contains(&key.len())
        && key
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'.')
}

/// Values each operator needs; None for an operator the report does not support.
fn operator_values(operator: &str) -> Option<usize> {
    match operator {
        "*" | "!*" | "w" | "lw" | "m" | "lm" => Some(0),
        "=" | "!" | "~" | "!~" | ">=" | "<=" => Some(1),
        "><" => Some(2),
        _ => None,
    }
}

pub fn validate_report(query: &ReportQuery) -> Result<(), ApiError> {
    let invalid = |message| Err(business_error(ErrorCode::InvalidInput, message));
    let mut seen = HashSet::new();
    if !["year", "month", "week", "day"].contains(&query.columns.as_str())
        || !valid_report_key(&query.criterion)
        || query.filters.len() > 30
        || !query
            .filters
            .iter()
            .all(|filter| valid_report_key(&filter.key) && seen.insert(&filter.key))
    {
        return invalid("Tùy chọn báo cáo không hợp lệ.");
    }
    for filter in &query.filters {
        let complete = operator_values(&filter.operator) == Some(filter.values.len())
            && filter
                .values
                .iter()
                .all(|value| !value.trim().is_empty() && value.chars().count() <= 255);
        if !complete {
            return invalid("Vui lòng điền đủ giá trị cho các bộ lọc.");
        }
        if filter.key == "spent_on" {
            if !filter.values.iter().all(|date| valid_date(date)) {
                return invalid("Ngày lọc không hợp lệ.");
            }
            if filter.operator == "><" && filter.values[0] > filter.values[1] {
                return invalid("Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.");
            }
        }
    }
    Ok(())
}
