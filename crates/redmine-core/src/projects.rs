use crate::{ApiError, ErrorCode, NamedId, business_error, valid_date};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct ParentRef {
    pub id: u32,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct ProjectItem {
    pub id: u32,
    pub name: String,
    pub parent: Option<ParentRef>,
    // 1 active, 5 closed, 9 archived.
    pub status: Option<u8>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
pub struct ExplorerTask {
    pub id: u32,
    pub subject: String,
    pub project: NamedId,
    pub parent: Option<ParentRef>,
    pub tracker: NamedId,
    pub status: NamedId,
    pub assigned_to: Option<NamedId>,
    pub spent_hours: Option<f64>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExplorerQuery {
    pub only_mine: bool,
    pub include_inactive: bool,
    // YYYY-MM-DD; null loads tasks of any age.
    pub created_since: Option<String>,
    // Null loads every project; subprojects of a listed project are included.
    pub project_ids: Option<Vec<u32>>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, TS)]
pub struct ExplorerData {
    pub projects: Vec<ProjectItem>,
    pub tasks: Vec<ExplorerTask>,
}

/// Issues read each time the light project view asks for more.
pub const PROJECT_TASK_PAGE: usize = 25;

/// One page of a single project's issues, without its subprojects.
#[derive(Clone, Debug, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProjectTaskQuery {
    pub project_id: u32,
    pub only_mine: bool,
    pub only_open: bool,
    // YYYY-MM-DD; null reads issues of any age.
    pub created_since: Option<String>,
    // Part of the subject; empty for every issue.
    pub search: String,
    pub offset: usize,
}

pub fn validate_project_tasks(query: &ProjectTaskQuery) -> Result<(), ApiError> {
    if query.project_id == 0 || query.offset > 100_000 || query.search.chars().count() > 255 {
        return Err(ApiError::new(ErrorCode::InvalidInput));
    }
    if query
        .created_since
        .as_deref()
        .is_some_and(|date| !valid_date(date))
    {
        return Err(business_error(
            ErrorCode::InvalidInput,
            "Ngày lọc không hợp lệ.",
        ));
    }
    Ok(())
}

pub fn validate_explorer(query: &ExplorerQuery) -> Result<(), ApiError> {
    if query
        .created_since
        .as_deref()
        .is_some_and(|date| !valid_date(date))
    {
        return Err(business_error(
            ErrorCode::InvalidInput,
            "Ngày lọc không hợp lệ.",
        ));
    }
    if query
        .project_ids
        .as_ref()
        .is_some_and(|ids| ids.len() > 500 || ids.contains(&0))
    {
        return Err(business_error(
            ErrorCode::InvalidInput,
            "Danh sách dự án không hợp lệ hoặc vượt quá 500 dự án.",
        ));
    }
    Ok(())
}
