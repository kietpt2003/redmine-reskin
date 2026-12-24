use crate::{ApiError, ErrorCode, FieldOption, NamedId, ReportCondition, business_error};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use ts_rs::TS;

/// Tasks read at a time from each list: the most Redmine sends at once.
pub const TASK_PAGE: usize = 100;
/// The filters that tie a task to the signed-in user; Redmine cannot combine them with "or".
pub const RELATIONS: [&str; 3] = ["assigned_to_id", "author_id", "watcher_id"];

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct TaskFilter {
    pub key: String,
    pub label: String,
    // Redmine's filter type, such as list_status, date, text or relation.
    pub kind: String,
    // Redmine's heading for the filter; empty for the main ones.
    pub group: String,
    // The choices are loaded separately when the filter is used.
    pub remote: bool,
    pub options: Vec<FieldOption>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct TaskOperators {
    pub kind: String,
    pub operators: Vec<FieldOption>,
}

/// Every filter Redmine offers this account in its issue list.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct TaskOptions {
    pub filters: Vec<TaskFilter>,
    pub operators: Vec<TaskOperators>,
    // Choices of the relation operators that take a project.
    pub projects: Vec<FieldOption>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[serde(deny_unknown_fields)]
pub struct TaskQuery {
    /// Keeps tasks matching any of these RELATIONS; empty for all tasks.
    pub related: Vec<String>,
    pub filters: Vec<ReportCondition>,
    pub sort: String,
    /// The previous page's `next`; empty for the first page.
    pub offsets: Vec<Option<usize>>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct Task {
    pub id: u32,
    pub subject: String,
    pub project: NamedId,
    pub tracker: NamedId,
    pub status: NamedId,
    pub priority: Option<NamedId>,
    pub author: Option<NamedId>,
    pub assigned_to: Option<NamedId>,
    pub done_ratio: u8,
    pub start_date: Option<String>,
    pub due_date: Option<String>,
    pub created_on: String,
    pub updated_on: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct TaskPage {
    pub tasks: Vec<Task>,
    // Only counted for the first page.
    pub total: Option<usize>,
    // Where each list continues, null for the finished ones.
    pub next: Vec<Option<usize>>,
}

/// Fewest and most values an operator takes; None for one the app does not know.
fn operator_values(operator: &str) -> Option<(usize, usize)> {
    Some(match operator {
        "*" | "!*" | "o" | "c" | "*o" | "!o" => (0, 0),
        "t" | "ld" | "nd" | "w" | "lw" | "l2w" | "nw" | "m" | "lm" | "nm" | "y" => (0, 0),
        "><" => (2, 2),
        "=" | "!" | "ev" | "!ev" | "cf" => (1, 200),
        "~" | "*~" | "!~" | "^" | "$" | ">=" | "<=" | "=p" | "=!p" | "!p" => (1, 1),
        "<t+" | ">t+" | "><t+" | "t+" | "<t-" | ">t-" | "><t-" | "t-" => (1, 1),
        _ => return None,
    })
}

pub fn known_operator(operator: &str) -> bool {
    operator_values(operator).is_some()
}

pub fn validate_tasks(query: &TaskQuery) -> Result<(), ApiError> {
    let invalid = |message| Err(business_error(ErrorCode::InvalidInput, message));
    let mut seen = HashSet::new();
    let relations = query
        .related
        .iter()
        .all(|key| RELATIONS.contains(&key.as_str()) && seen.insert(key));
    if !relations
        || ![
            "updated_on:desc",
            "updated_on:asc",
            "created_on:desc",
            "created_on:asc",
        ]
        .contains(&query.sort.as_str())
        || !(query.offsets.is_empty() || query.offsets.len() == query.related.len().max(1))
        || query
            .offsets
            .iter()
            .flatten()
            .any(|offset| *offset > 100_000)
        || query
            .filters
            .iter()
            .any(|filter| seen.contains(&filter.key))
    {
        return invalid("Bộ lọc công việc không hợp lệ.");
    }
    valid_conditions(&query.filters)
}

/// Filters as Redmine takes them: each once, with the values its operator needs.
pub fn valid_conditions(filters: &[ReportCondition]) -> Result<(), ApiError> {
    let invalid = |message| Err(business_error(ErrorCode::InvalidInput, message));
    let mut seen = HashSet::new();
    if filters.len() > 60
        || !filters
            .iter()
            .all(|filter| crate::valid_report_key(&filter.key) && seen.insert(&filter.key))
    {
        return invalid("Bộ lọc không hợp lệ.");
    }
    let complete = filters.iter().all(|filter| {
        operator_values(&filter.operator)
            .is_some_and(|(min, max)| (min..=max).contains(&filter.values.len()))
            && filter
                .values
                .iter()
                .all(|value| !value.trim().is_empty() && value.chars().count() <= 255)
    });
    if !complete {
        return invalid("Vui lòng điền đủ giá trị cho các bộ lọc.");
    }
    Ok(())
}
