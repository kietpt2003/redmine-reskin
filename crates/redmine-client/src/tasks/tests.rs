use super::*;
use axum::{
    Json, Router,
    extract::{RawQuery, State},
    http::StatusCode as Status,
    routing::get,
};
use serde_json::json;
use std::sync::{Arc, Mutex};

type Queries = Arc<Mutex<Vec<Vec<(String, String)>>>>;

const PAGE: &str = r#"<select id="add_filter_select"><option value="">&nbsp;</option><option value="status_id">Status</option><option value="cf_7">Team</option><optgroup label="Date"><option value="due_date">Due date</option></optgroup><optgroup label="Relations"><option value="relates">Related to</option></optgroup></select>
<script>
var operatorLabels = {"=":"is","!":"is not","o":"open","t":"today","><":"between","=p":"any issues in project","new":"future"};
var operatorByType = {"list_status":["o","=","!","new","="],"date":["t","><"],"relation":["=","=p"]};
var availableFilters = {"cf_7":{"type":"list","name":"Team","values":["MB","BE"]},"due_date":{"type":"date","name":"Due date"},"relates":{"type":"relation","name":"Related to"},"status_id":{"type":"list_status","name":"Status","remote":true},"hidden_one":{"type":"list","name":"Unlisted"},"bad key":{"type":"list","name":"Bad"}};
var allProjects = [["Hub","1"],["\u00bb Agent","2"]];
</script>"#;

/// Issue `id` was updated at minute `id`: 1-120 are assigned to me, 101-130 written by me and
/// 111-115 watched.
fn matches(id: u32, key: &str) -> bool {
    match key {
        "assigned_to_id" => (1..=120).contains(&id),
        "author_id" => (101..=130).contains(&id),
        "watcher_id" => (111..=115).contains(&id),
        _ => id != 130,
    }
}

async fn mock() -> (RedmineSession, Queries, tokio::task::JoinHandle<()>) {
    async fn issues(
        State(queries): State<Queries>,
        RawQuery(query): RawQuery,
    ) -> (Status, Json<Value>) {
        let query: Vec<(String, String)> =
            url::form_urlencoded::parse(query.unwrap_or_default().as_bytes())
                .into_owned()
                .collect();
        queries.lock().unwrap().push(query.clone());
        let values = |name: &str| -> Vec<&str> {
            query
                .iter()
                .filter(|(key, _)| key == name)
                .map(|(_, value)| value.as_str())
                .collect()
        };
        if values("f[]").contains(&"broken") {
            return (
                Status::UNPROCESSABLE_ENTITY,
                Json(json!({"errors":["Broken is invalid"]})),
            );
        }
        let number = |name: &str| values(name)[0].parse::<usize>().unwrap();
        let mut ids: Vec<u32> = (1..=200)
            .filter(|id| {
                values("f[]")
                    .iter()
                    .all(|key| key.is_empty() || matches(*id, key))
            })
            .collect();
        if values("sort")[0].contains(":desc") {
            ids.reverse();
        }
        let page: Vec<Value> = ids
            .iter()
            .skip(number("offset"))
            .take(number("limit"))
            .map(|id| {
                let at = format!("2026-12-01T{:02}:{:02}:00Z", id / 60, id % 60);
                json!({"id":id,"subject":"Task","project":{"id":1,"name":"Demo"},"tracker":{"id":1,"name":"Task"},"status":{"id":1,"name":"New"},"done_ratio":0,"created_on":at,"updated_on":at,"description":"ignored"})
            })
            .collect();
        (
            Status::OK,
            Json(json!({"issues":page,"total_count":ids.len(),"offset":number("offset")})),
        )
    }
    let queries: Queries = Default::default();
    let app = Router::new()
        .route("/issues", get(|| async { PAGE }))
        .route("/issues.json", get(issues))
        .route(
            "/my/api_key",
            get(|| async { "<pre>abcdefghijklmnopqrstuvwxyz0123456789abcd</pre>" }),
        )
        .route(
            "/queries/filter",
            get(|RawQuery(query): RawQuery| async move {
                assert_eq!(query.unwrap(), "type=IssueQuery&name=status_id");
                Json(json!([["New", "1"]]))
            }),
        )
        .with_state(queries.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = Url::parse(&format!("http://{}/", listener.local_addr().unwrap())).unwrap();
    let task = tokio::spawn(async {
        axum::serve(listener, app).await.unwrap();
    });
    (RedmineSession::new(base).unwrap(), queries, task)
}

fn condition(key: &str, operator: &str, values: &[&str]) -> ReportCondition {
    ReportCondition {
        key: key.into(),
        operator: operator.into(),
        values: values.iter().map(|value| (*value).into()).collect(),
    }
}
fn query(related: &[&str], filters: Vec<ReportCondition>) -> TaskQuery {
    TaskQuery {
        related: related.iter().map(|key| (*key).into()).collect(),
        filters,
        sort: "updated_on:desc".into(),
        offsets: vec![],
    }
}
fn ids(page: &TaskPage) -> Vec<u32> {
    page.tasks.iter().map(|task| task.id).collect()
}

#[tokio::test]
async fn lists_every_filter_with_redmines_groups_order_and_operators() {
    let (session, _, server) = mock().await;
    let options = session.task_options().await.unwrap();
    let listed: Vec<_> = options
        .filters
        .iter()
        .map(|filter| (filter.key.as_str(), filter.group.as_str()))
        .collect();
    assert_eq!(
        listed,
        [
            ("status_id", ""),
            ("cf_7", ""),
            ("due_date", "Date"),
            ("relates", "Relations"),
            ("hidden_one", ""),
        ]
    );
    assert!(options.filters[0].remote);
    let status = options
        .operators
        .iter()
        .find(|item| item.kind == "list_status")
        .unwrap();
    let labels: Vec<_> = status.operators.iter().map(|o| o.label.as_str()).collect();
    assert_eq!(labels, ["open", "is", "is not"]);
    assert_eq!(options.projects[1].label, "» Agent");
    let choices = session.task_filter_options("status_id").await.unwrap();
    assert_eq!(choices[0].label, "New");
    assert!(session.task_filter_options("../x").await.is_err());
    assert!(parse_options("<h1>Home</h1>").is_err());
    server.abort();
}

#[tokio::test]
async fn related_tasks_are_merged_once_in_order_with_an_exact_total() {
    let (session, queries, server) = mock().await;
    let mut query = query(&RELATIONS, vec![condition("status_id", "o", &[])]);
    let page = session.tasks(&query).await.unwrap();
    // 130 is hidden by the status filter, and the shared tasks count once. Assigned tasks 1-20
    // are unread, so nothing older than 21 can be shown yet.
    assert_eq!(page.total, Some(129));
    assert_eq!(ids(&page), (21..=129).rev().collect::<Vec<_>>());
    assert_eq!(page.next, [Some(100), None, None]);
    query.offsets = page.next;
    queries.lock().unwrap().clear();
    let page = session.tasks(&query).await.unwrap();
    assert_eq!((page.total, page.next), (None, vec![None, None, None]));
    assert_eq!(page.tasks.len(), 20);
    // Finished lists are not read again.
    assert_eq!(queries.lock().unwrap().len(), 1);
    query.offsets = vec![];
    query.sort = "created_on:asc".into();
    let page = session.tasks(&query).await.unwrap();
    assert_eq!(ids(&page), (1..=100).collect::<Vec<_>>());
    assert_eq!(page.next, [Some(100), Some(0), Some(0)]);

    // Short lists need no extra requests to be counted.
    queries.lock().unwrap().clear();
    let short = self::query(&["author_id", "watcher_id"], vec![]);
    let page = session.tasks(&short).await.unwrap();
    assert_eq!((page.total, page.tasks.len()), (Some(30), 30));
    assert_eq!(queries.lock().unwrap().len(), 2);
    server.abort();
}

#[tokio::test]
async fn one_relation_or_none_is_a_single_redmine_query() {
    let (session, queries, server) = mock().await;
    let mut one = query(
        &["assigned_to_id"],
        vec![condition("status_id", "=", &["1", "2"])],
    );
    one.offsets = vec![Some(50)];
    let page = session.tasks(&one).await.unwrap();
    assert_eq!(ids(&page), (1..=70).rev().collect::<Vec<_>>());
    let expected = [
        ("set_filter", "1"),
        ("sort", "updated_on:desc,id:desc"),
        ("f[]", "status_id"),
        ("op[status_id]", "="),
        ("v[status_id][]", "1"),
        ("v[status_id][]", "2"),
        ("f[]", "assigned_to_id"),
        ("op[assigned_to_id]", "="),
        ("v[assigned_to_id][]", "me"),
        ("f[]", ""),
        ("limit", "100"),
        ("offset", "50"),
    ]
    .map(|(key, value)| (key.to_owned(), value.to_owned()));
    assert_eq!(*queries.lock().unwrap(), vec![expected.to_vec()]);
    let all = session.tasks(&query(&[], vec![])).await.unwrap();
    assert_eq!(all.total, Some(200));
    let error = session
        .tasks(&query(&[], vec![condition("broken", "*", &[])]))
        .await
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::ValidationFailed);
    assert_eq!(error.message, "Broken is invalid");
    server.abort();
}

#[test]
fn incomplete_or_unknown_queries_are_rejected() {
    assert!(validate_tasks(&query(&RELATIONS, vec![])).is_ok());
    for bad in [
        condition("status_id", "=", &[]),
        condition("status_id", "o", &["1"]),
        condition("status_id", "drop", &["1"]),
        condition("due_date", "><", &["2026-12-01"]),
        condition("due_date", "t+", &[" "]),
        condition("due]", "t", &[]),
        condition("author_id", "=", &["me"]),
    ] {
        assert!(validate_tasks(&query(&RELATIONS, vec![bad])).is_err());
    }
    assert!(validate_tasks(&query(&["project_id"], vec![])).is_err());
    let mut long = query(&RELATIONS, vec![]);
    long.offsets = vec![Some(1), None];
    assert!(validate_tasks(&long).is_err());
    long.offsets.push(Some(100_001));
    assert!(validate_tasks(&long).is_err());
    long.offsets[2] = Some(100_000);
    assert!(validate_tasks(&long).is_ok());
    long.sort = "subject".into();
    assert!(validate_tasks(&long).is_err());
}
