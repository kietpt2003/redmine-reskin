use super::*;
use axum::{Json, Router, extract::RawQuery, extract::State, routing::get};
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};

type Queries = Arc<Mutex<Vec<Vec<(String, String)>>>>;

fn parse(query: Option<String>) -> Vec<(String, String)> {
    url::form_urlencoded::parse(query.unwrap_or_default().as_bytes())
        .into_owned()
        .collect()
}
fn value<'a>(query: &'a [(String, String)], name: &str) -> &'a str {
    &query.iter().find(|(key, _)| key == name).unwrap().1
}

/// 1050 time logs of two people in December.
async fn mock() -> (RedmineSession, Queries, tokio::task::JoinHandle<()>) {
    let queries: Queries = Default::default();
    async fn entries(State(queries): State<Queries>, RawQuery(query): RawQuery) -> Json<Value> {
        let query = parse(query);
        let offset: usize = value(&query, "offset").parse().unwrap();
        queries.lock().unwrap().push(query);
        let page: Vec<Value> = (offset..1050).take(100).map(|id| json!({"id":id + 1,"spent_on":"2026-12-01","hours":1.5,"user":{"id":42 + id % 2,"name":"User"},"project":{"id":1,"name":"Demo"},"issue":{"id":11},"comments":null})).collect();
        Json(json!({"time_entries":page,"total_count":1050,"offset":offset}))
    }
    let app = Router::new()
        .route("/time_entries.json", get(entries))
        .route(
            "/issues.json",
            get(|RawQuery(query): RawQuery| async move {
                let query = parse(query);
                assert_eq!(value(&query, "status_id"), "*");
                let extra = value(&query, "issue_id") == "99";
                let id = if extra { 5 } else { 11 };
                Json(json!({"issues":[{"id":id,"subject":"Task","project":{"id":1,"name":"Demo"},"tracker":{"id":1,"name":"Task"},"status":{"id":1,"name":"New"},"done_ratio":0}],"total_count":1,"offset":0}))
            }),
        )
        .route(
            "/time_entries/report",
            get(|| async {
                r#"<select id="add_filter_select"><option value="user_id">User</option><optgroup label="User"><option value="user.group">User's group</option></optgroup></select><script>var operatorByType = {"list":["=","!"]};
var availableFilters = {"user.group":{"type":"list","name":"User's group"},"user_id":{"type":"list","name":"User","remote":true}};</script>"#
            }),
        )
        .route(
            "/my/api_key",
            get(|| async { "<pre>abcdefghijklmnopqrstuvwxyz0123456789abcd</pre>" }),
        )
        .with_state(queries.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = Url::parse(&format!("http://{}/", listener.local_addr().unwrap())).unwrap();
    let task = tokio::spawn(async {
        axum::serve(listener, app).await.unwrap();
    });
    (RedmineSession::new(base).unwrap(), queries, task)
}
fn query(key: &str, values: &[&str], offset: usize) -> TeamQuery {
    TeamQuery {
        month: "2026-12".into(),
        filters: vec![ReportCondition {
            key: key.into(),
            operator: "=".into(),
            values: values.iter().map(|value| (*value).into()).collect(),
        }],
        offset,
    }
}

#[tokio::test]
async fn reads_a_large_month_of_several_people_in_parts() {
    let (session, queries, server) = mock().await;
    let first = session
        .team_entries(&query("user_id", &["me", "43"], 0))
        .await
        .unwrap();
    assert_eq!(
        (first.entries.len(), first.total, first.next),
        (1000, 1050, Some(1000))
    );
    assert_eq!(first.entries[1].user.id, 43);
    let rest = session
        .team_entries(&query("user_id", &["me", "43"], 1000))
        .await
        .unwrap();
    assert_eq!((rest.entries.len(), rest.next), (50, None));
    let queries = queries.lock().unwrap();
    assert_eq!(queries.len(), 11);
    let all = |name: &str| -> Vec<&str> {
        let same = queries[0].iter().filter(|(key, _)| key == name);
        same.map(|(_, value)| value.as_str()).collect()
    };
    assert_eq!(all("f[]"), ["user_id", "spent_on", ""]);
    assert_eq!(all("v[user_id][]"), ["me", "43"]);
    assert_eq!(all("op[spent_on]"), ["><"]);
    assert_eq!(all("v[spent_on][]"), ["2026-12-01", "2026-12-31"]);
    server.abort();
}

#[tokio::test]
async fn lists_time_log_filters_and_looks_up_issues_together() {
    let (session, _, server) = mock().await;
    let options = session.team_options().await.unwrap();
    assert_eq!(options.filters[0].key, "user_id");
    assert_eq!(options.filters[1].group, "User");
    let lookup = |ids: Vec<u32>| IssueLookup { ids };
    let issues = session.issues(&lookup(vec![11, 12])).await.unwrap();
    assert_eq!(issues.len(), 1);
    assert!(session.issues(&lookup(vec![99])).await.is_err());
    for bad in [vec![], vec![0], (1..=101).collect()] {
        assert!(session.issues(&lookup(bad)).await.is_err());
    }
    server.abort();
}

#[test]
fn invalid_team_queries_are_rejected() {
    assert!(validate_team(&query("user_id", &["me"], 0)).is_ok());
    assert!(validate_team(&query("spent_on", &["2026-12-01"], 0)).is_err());
    assert!(validate_team(&query("user_id", &[], 0)).is_err());
    assert!(validate_team(&query("user]", &["1"], 0)).is_err());
    assert!(validate_team(&query("user_id", &["1"], 100_001)).is_err());
    let mut twice = query("user_id", &["1"], 0);
    twice.filters.push(twice.filters[0].clone());
    assert!(validate_team(&twice).is_err());
}
