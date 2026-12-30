use super::*;
use redmine_core::*;
use serde::{Deserialize, de::DeserializeOwned};
use std::collections::{HashMap, HashSet};

// Pages are read one at a time: this Redmine slows down under parallel issue scans.
// The whole load must finish before the Pages Worker (100s) and Cloudflare (125s) give up.
const TIME_BUDGET: Duration = Duration::from_secs(80);
// Keeps the query string well below common proxy limits.
const PROJECTS_PER_QUERY: usize = 100;

#[derive(Deserialize)]
struct Page<T> {
    #[serde(alias = "projects", alias = "issues")]
    items: Vec<T>,
    total_count: usize,
    offset: usize,
}

impl RedmineSession {
    pub async fn explorer(&self, query: &ExplorerQuery) -> Result<ExplorerData, ApiError> {
        self.explorer_within(query, TIME_BUDGET).await
    }

    /// Only the active projects: one request for every 100 of them, and no issues.
    pub async fn project_list(&self) -> Result<Vec<ProjectItem>, ApiError> {
        let params = [("status".to_owned(), "1".to_owned())];
        let mut projects: Vec<ProjectItem> =
            tokio::time::timeout(TIME_BUDGET, self.collect("projects.json", &params))
                .await
                .unwrap_or_else(|_| Err(ApiError::new(ErrorCode::UpstreamUnavailable)))?;
        let mut seen = HashSet::new();
        projects.retain(|project| seen.insert(project.id));
        Ok(projects)
    }

    /// Always a single small issue request, however large the project is.
    pub async fn project_tasks(&self, query: &ProjectTaskQuery) -> Result<TaskPage, ApiError> {
        validate_project_tasks(query)?;
        let filter = |key: &str, operator: &str, value: Option<String>| ReportCondition {
            key: key.into(),
            operator: operator.into(),
            values: value.into_iter().collect(),
        };
        let mut filters = vec![
            filter("project_id", "=", Some(query.project_id.to_string())),
            filter("status_id", if query.only_open { "o" } else { "*" }, None),
        ];
        if query.only_mine {
            filters.push(filter("assigned_to_id", "=", Some("me".into())));
        }
        if let Some(date) = &query.created_since {
            filters.push(filter("created_on", ">=", Some(date.clone())));
        }
        let search = query.search.trim();
        if !search.is_empty() {
            filters.push(filter("subject", "~", Some(search.into())));
        }
        let tasks = TaskQuery {
            related: vec![],
            filters,
            sort: "updated_on:desc".into(),
            offsets: vec![],
        };
        let page = self
            .task_page(&tasks, &[], query.offset, PROJECT_TASK_PAGE)
            .await?;
        let read = query.offset + page.issues.len();
        Ok(TaskPage {
            next: vec![(read < page.total_count).then_some(read)],
            total: Some(page.total_count),
            tasks: page.issues,
        })
    }

    async fn explorer_within(
        &self,
        query: &ExplorerQuery,
        budget: Duration,
    ) -> Result<ExplorerData, ApiError> {
        tokio::time::timeout(budget, self.load_explorer(query))
            .await
            .unwrap_or_else(|_| {
                Err(business_error(
                    ErrorCode::UpstreamUnavailable,
                    "Redmine phản hồi quá lâu. Hãy thu hẹp bộ lọc (Created: Last 2 Months, Only Favorite Projects) rồi thử lại.",
                ))
            })
    }

    async fn load_explorer(&self, query: &ExplorerQuery) -> Result<ExplorerData, ApiError> {
        validate_explorer(query)?;
        if query.project_ids.as_ref().is_some_and(Vec::is_empty) {
            return Ok(ExplorerData::default());
        }
        // A chosen project may sit above a closed one, so its whole hierarchy is needed.
        let statuses: &[&str] = if query.include_inactive || query.project_ids.is_some() {
            &["1", "5", "9"]
        } else {
            &["1"]
        };
        let mut projects: Vec<ProjectItem> = Vec::new();
        for status in statuses {
            let params = [("status".to_owned(), (*status).to_owned())];
            match self.collect("projects.json", &params).await {
                Ok(page) => projects.extend(page),
                // Closed/archived lists can be unavailable to ordinary accounts.
                Err(error)
                    if *status != "1"
                        && matches!(
                            error.code,
                            ErrorCode::PermissionDenied | ErrorCode::UnexpectedResponse
                        ) => {}
                Err(error) => return Err(error),
            }
        }
        let mut seen = HashSet::new();
        projects.retain(|project| seen.insert(project.id));
        if let Some(ids) = &query.project_ids {
            let selected = with_descendants(ids, &projects);
            projects.retain(|project| selected.contains(&project.id));
        }
        if !query.include_inactive {
            projects.retain(|project| project.status.is_none_or(|status| status == 1));
        }

        let mut tasks: Vec<ExplorerTask> = Vec::new();
        if query.include_inactive && query.project_ids.is_none() {
            tasks = self
                .collect("issues.json", &issue_filters(query, &[]))
                .await?;
        } else {
            for chunk in projects.chunks(PROJECTS_PER_QUERY) {
                tasks.extend(
                    self.collect::<ExplorerTask>("issues.json", &issue_filters(query, chunk))
                        .await?,
                );
            }
        }
        let mut seen = HashSet::new();
        tasks.retain(|task| seen.insert(task.id));
        Ok(ExplorerData { projects, tasks })
    }

    async fn collect<T: DeserializeOwned>(
        &self,
        path: &str,
        params: &[(String, String)],
    ) -> Result<Vec<T>, ApiError> {
        let mut items = Vec::new();
        let mut offset = 0;
        loop {
            let mut target = self.endpoint(path);
            target
                .query_pairs_mut()
                .extend_pairs(params)
                .append_pair("limit", "100")
                .append_pair("offset", &offset.to_string());
            let page: Page<T> = self.json(target).await?;
            let count = page.items.len();
            if page.offset != offset || (count == 0 && offset < page.total_count) {
                return Err(ApiError::new(ErrorCode::UnexpectedResponse));
            }
            items.extend(page.items);
            offset += count;
            if offset >= page.total_count {
                return Ok(items);
            }
        }
    }
}

fn issue_filters(query: &ExplorerQuery, projects: &[ProjectItem]) -> Vec<(String, String)> {
    let mut params = vec![
        ("set_filter".to_owned(), "1".to_owned()),
        ("sort".to_owned(), "id:desc".to_owned()),
    ];
    let mut filter = |field: &str, operator: &str, values: Vec<String>| {
        params.push(("f[]".to_owned(), field.to_owned()));
        params.push((format!("op[{field}]"), operator.to_owned()));
        params.extend(
            values
                .into_iter()
                .map(|value| (format!("v[{field}][]"), value)),
        );
    };
    filter("status_id", "*", vec![]);
    if !projects.is_empty() {
        let ids = projects.iter().map(|project| project.id.to_string());
        filter("project_id", "=", ids.collect());
    }
    if query.only_mine {
        filter("assigned_to_id", "=", vec!["me".to_owned()]);
    }
    if let Some(date) = &query.created_since {
        filter("created_on", ">=", vec![date.clone()]);
    }
    params
}

fn with_descendants(ids: &[u32], projects: &[ProjectItem]) -> HashSet<u32> {
    let mut children: HashMap<u32, Vec<u32>> = HashMap::new();
    for project in projects {
        if let Some(parent) = &project.parent {
            children.entry(parent.id).or_default().push(project.id);
        }
    }
    let mut selected = HashSet::new();
    let mut queue = ids.to_vec();
    while let Some(id) = queue.pop() {
        if selected.insert(id) {
            queue.extend(children.get(&id).into_iter().flatten());
        }
    }
    selected
}

#[cfg(test)]
mod tests;
