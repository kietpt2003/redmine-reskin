use super::*;
use axum::{
    Json, Router,
    extract::{RawQuery, State},
    http::{HeaderMap, StatusCode as HttpStatus},
    response::{IntoResponse, Response},
    routing::get,
};
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};

type Queries = Arc<Mutex<Vec<Vec<(String, String)>>>>;
const KEY: &str = "0123456789abcdef0123456789abcdef01234567";

struct Mock {
    session: RedmineSession,
    issues: Queries,
    task: tokio::task::JoinHandle<()>,
}
impl Drop for Mock {
    fn drop(&mut self) {
        self.task.abort();
    }
}

fn pairs(query: Option<String>) -> Vec<(String, String)> {
    url::form_urlencoded::parse(query.unwrap_or_default().as_bytes())
        .into_owned()
        .collect()
}
fn one(query: &[(String, String)], key: &str) -> String {
    query
        .iter()
        .find(|(name, _)| name == key)
        .map(|(_, value)| value.clone())
        .unwrap_or_default()
}
fn all(query: &[(String, String)], key: &str) -> Vec<String> {
    query
        .iter()
        .filter(|(name, _)| name == key)
        .map(|(_, value)| value.clone())
        .collect()
}
fn page(key: &str, items: Vec<Value>, query: &[(String, String)]) -> Response {
    let offset: usize = one(query, "offset").parse().unwrap();
    let total = items.len();
    // The server caps pages at two items, whatever limit is requested.
    let items: Vec<Value> = items.into_iter().skip(offset).take(2).collect();
    Json(json!({key: items, "total_count": total, "offset": offset, "limit": 2})).into_response()
}

async fn mock(projects: Vec<Value>) -> Mock {
    let issues: Queries = Default::default();
    let log = issues.clone();
    let known = projects.clone();
    let app = Router::new()
        .route("/my/api_key", get(|| async { format!("<pre>{KEY}</pre>") }))
        .route(
            "/projects.json",
            get(
                move |State(_): State<Queries>, headers: HeaderMap, RawQuery(query): RawQuery| {
                    let projects = projects.clone();
                    async move {
                        if headers.get("x-redmine-api-key").is_none() {
                            return HttpStatus::UNAUTHORIZED.into_response();
                        }
                        let query = pairs(query);
                        let status = one(&query, "status");
                        if status == "9" {
                            return HttpStatus::FORBIDDEN.into_response();
                        }
                        let items = projects
                            .into_iter()
                            .filter(|project| status.parse().ok() == project["status"].as_u64())
                            .collect();
                        page("projects", items, &query)
                    }
                },
            ),
        )
        .route(
            "/issues.json",
            get(
                move |State(log): State<Queries>, RawQuery(query): RawQuery| {
                    let known = known.clone();
                    async move {
                        let query = pairs(query);
                        let wanted = all(&query, "v[project_id][]");
                        let items = known
                            .iter()
                            .filter(|p| wanted.is_empty() || wanted.contains(&p["id"].to_string()))
                            .map(|p| {
                                json!({"id": 100 + p["id"].as_u64().unwrap(), "subject": "Task",
                                "project": {"id": p["id"], "name": p["name"]},
                                "tracker": {"id": 1, "name": "Task"},
                                "status": {"id": 1, "name": "New"}, "spent_hours": 1.5, "done_ratio": 10,
                                "created_on": "2026-12-01T00:00:00Z", "updated_on": "2026-12-02T00:00:00Z"})
                            })
                            .collect();
                        log.lock().unwrap().push(query.clone());
                        page("issues", items, &query)
                    }
                },
            ),
        )
        .with_state(log);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = Url::parse(&format!("http://{}/", listener.local_addr().unwrap())).unwrap();
    let session = RedmineSession::new(base).unwrap();
    let task = tokio::spawn(async {
        axum::serve(listener, app).await.unwrap();
    });
    Mock {
        session,
        issues,
        task,
    }
}

fn hierarchy() -> Vec<Value> {
    // 1 (active) > 2 (closed) > 3 (active); 4 is unrelated.
    vec![
        json!({"id": 1, "name": "Root", "identifier": "root", "status": 1}),
        json!({"id": 2, "name": "Closed", "status": 5, "parent": {"id": 1, "name": "Root"}}),
        json!({"id": 3, "name": "Leaf", "status": 1, "parent": {"id": 2, "name": "Closed"}}),
        json!({"id": 4, "name": "Other", "status": 1}),
    ]
}
fn ids<T>(items: &[T], id: impl Fn(&T) -> u32) -> Vec<u32> {
    let mut ids: Vec<u32> = items.iter().map(id).collect();
    ids.sort_unstable();
    ids
}

#[tokio::test]
async fn default_scope_reads_every_page_of_active_projects() {
    let mock = mock(hierarchy()).await;
    let query = ExplorerQuery {
        only_mine: true,
        created_since: Some("2026-10-23".into()),
        ..Default::default()
    };
    let data = mock.session.explorer(&query).await.unwrap();
    assert_eq!(ids(&data.projects, |p| p.id), [1, 3, 4]);
    assert_eq!(ids(&data.tasks, |t| t.id), [101, 103, 104]);
    let sent = mock.issues.lock().unwrap();
    assert_eq!(sent.len(), 2, "three tasks at two per page");
    assert_eq!(one(&sent[0], "op[status_id]"), "*");
    assert_eq!(all(&sent[0], "v[assigned_to_id][]"), ["me"]);
    assert_eq!(one(&sent[0], "op[created_on]"), ">=");
    assert_eq!(all(&sent[0], "v[created_on][]"), ["2026-10-23"]);
    assert_eq!(all(&sent[0], "v[project_id][]"), ["1", "3", "4"]);
}

#[tokio::test]
async fn favorites_reach_active_descendants_through_a_closed_project() {
    let mock = mock(hierarchy()).await;
    let mut query = ExplorerQuery {
        project_ids: Some(vec![1]),
        ..Default::default()
    };
    let data = mock.session.explorer(&query).await.unwrap();
    assert_eq!(ids(&data.projects, |p| p.id), [1, 3]);
    assert_eq!(ids(&data.tasks, |t| t.id), [101, 103]);
    query.include_inactive = true;
    let data = mock.session.explorer(&query).await.unwrap();
    assert_eq!(ids(&data.projects, |p| p.id), [1, 2, 3]);
}

#[tokio::test]
async fn all_projects_need_no_project_filter_and_empty_selection_makes_no_request() {
    let mock = mock(hierarchy()).await;
    let mut query = ExplorerQuery {
        include_inactive: true,
        ..Default::default()
    };
    let data = mock.session.explorer(&query).await.unwrap();
    assert_eq!(data.tasks.len(), 4);
    {
        let mut sent = mock.issues.lock().unwrap();
        assert!(all(&sent[0], "v[project_id][]").is_empty());
        assert!(all(&sent[0], "v[created_on][]").is_empty());
        sent.clear();
    }
    query.project_ids = Some(vec![]);
    assert!(
        mock.session
            .explorer(&query)
            .await
            .unwrap()
            .projects
            .is_empty()
    );
    query.project_ids = None;
    query.created_since = Some("2026-02-30".into());
    assert_eq!(
        mock.session.explorer(&query).await.unwrap_err().code,
        ErrorCode::InvalidInput
    );
    assert!(mock.issues.lock().unwrap().is_empty());
}

#[tokio::test]
async fn many_projects_are_split_into_short_queries() {
    let projects = (1..=150)
        .map(|id| json!({"id": id, "name": "P", "status": 1}))
        .collect();
    let mock = mock(projects).await;
    let data = mock
        .session
        .explorer(&ExplorerQuery::default())
        .await
        .unwrap();
    assert_eq!(data.tasks.len(), 150);
    let sent = mock.issues.lock().unwrap();
    assert!(
        sent.iter()
            .all(|query| all(query, "v[project_id][]").len() <= PROJECTS_PER_QUERY)
    );
}

#[tokio::test]
async fn whole_load_stops_at_its_time_budget() {
    let mock = mock(hierarchy()).await;
    let error = mock
        .session
        .explorer_within(&ExplorerQuery::default(), Duration::ZERO)
        .await
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::UpstreamUnavailable);
    assert!(error.message.contains("thu hẹp bộ lọc"));
    // The session stays usable for a narrower retry.
    assert!(
        mock.session
            .explorer(&ExplorerQuery::default())
            .await
            .is_ok()
    );
}

#[tokio::test]
async fn light_view_lists_active_projects_without_reading_issues() {
    let mock = mock(hierarchy()).await;
    let projects = mock.session.project_list().await.unwrap();
    assert_eq!(ids(&projects, |p| p.id), [1, 3, 4]);
    assert!(mock.issues.lock().unwrap().is_empty());
}

#[tokio::test]
async fn light_view_reads_one_small_page_of_one_project() {
    let mock = mock(hierarchy()).await;
    let mut query = ProjectTaskQuery {
        project_id: 3,
        only_mine: true,
        only_open: true,
        created_since: Some("2026-10-23".into()),
        search: " login ".into(),
        offset: 0,
    };
    let page = mock.session.project_tasks(&query).await.unwrap();
    assert_eq!(ids(&page.tasks, |t| t.id), [103]);
    assert_eq!((page.total, page.next), (Some(1), vec![None]));
    {
        let mut sent = mock.issues.lock().unwrap();
        assert_eq!(sent.len(), 1);
        assert_eq!(one(&sent[0], "limit"), "25");
        assert_eq!(all(&sent[0], "v[project_id][]"), ["3"]);
        assert_eq!(one(&sent[0], "op[status_id]"), "o");
        assert_eq!(all(&sent[0], "v[assigned_to_id][]"), ["me"]);
        assert_eq!(all(&sent[0], "v[created_on][]"), ["2026-10-23"]);
        assert_eq!(one(&sent[0], "op[subject]"), "~");
        assert_eq!(all(&sent[0], "v[subject][]"), ["login"]);
        sent.clear();
    }
    query.project_id = 0;
    assert_eq!(
        mock.session.project_tasks(&query).await.unwrap_err().code,
        ErrorCode::InvalidInput
    );
    assert!(mock.issues.lock().unwrap().is_empty());
}
