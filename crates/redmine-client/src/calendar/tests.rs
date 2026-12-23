use super::*;
use axum::{
    Form, Json, Router,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode as HttpStatus, header},
    response::{IntoResponse, Response},
    routing::get,
};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicUsize, Ordering},
    },
};
use tokio::sync::Mutex;

const FORM: &str = r#"<form id="issue-form" action="/issues/11"><input type="hidden" name="authenticity_token" value="fixture&amp;csrf"><input type="hidden" name="issue[lock_version]" value="4">
<label for="subject">Subject *</label><input id="subject" name="issue[subject]" value="Task &amp; test" required>
<label for="status">Status</label><select id="status" name="issue[status_id]"><option value="2" selected>In Progress</option><option value="77">Resolved</option><option value="99" disabled>Closed</option></select>
<label for="done">Progress</label><select id="done" name="issue[done_ratio]"><option value="20" selected>20 %</option><option value="100">100 %</option></select>
<label for="desc">Description</label><textarea id="desc" name="issue[description]">Test</textarea>
<input name="issue[priority_id]" value="1" disabled><input name="issue[assigned_to_id]" value="1" readonly>
<label for="cf">Review type</label><select id="cf" name="issue[custom_field_values][12][]" multiple><option value="A" selected>A</option><option value="B">B</option></select>
<input name="issue[admin]" value="yes"><input name="outside" value="secret"></form>"#;

fn demo_issue() -> Issue {
    serde_json::from_value(json!({"id":11,"subject":"Task & test","project":{"id":1,"name":"Demo"},"tracker":{"id":3,"name":"Task"},"status":{"id":2,"name":"In Progress"},"done_ratio":20})).unwrap()
}
#[derive(Clone)]
struct MockState {
    issue: Arc<Mutex<Issue>>,
    form: Arc<Mutex<String>>,
    writes: Arc<Mutex<Vec<HashMap<String, String>>>>,
    queries: Arc<Mutex<Vec<HashMap<String, String>>>>,
    fail_reload: Arc<AtomicBool>,
    reject_write: Arc<AtomicBool>,
    key: Arc<std::sync::Mutex<String>>,
    key_reads: Arc<AtomicUsize>,
    logs: Arc<Mutex<Vec<Value>>>,
    api_disabled: Arc<AtomicBool>,
}
struct Mock {
    state: MockState,
    session: RedmineSession,
    task: tokio::task::JoinHandle<()>,
}
impl Drop for Mock {
    fn drop(&mut self) {
        self.task.abort();
    }
}
const KEY: &str = "0123456789abcdef0123456789abcdef01234567";

fn authorized(state: &MockState, headers: &HeaderMap) -> bool {
    !state.api_disabled.load(Ordering::SeqCst)
        && headers
            .get("x-redmine-api-key")
            .is_some_and(|key| key.as_bytes() == state.key.lock().unwrap().as_bytes())
}
async fn mock() -> Mock {
    async fn detail(
        State(s): State<MockState>,
        Path(id): Path<String>,
        headers: HeaderMap,
    ) -> Response {
        if id.ends_with(".json") && !authorized(&s, &headers) {
            return HttpStatus::UNAUTHORIZED.into_response();
        }
        if s.fail_reload.load(Ordering::SeqCst) && !s.writes.lock().await.is_empty() {
            return (HttpStatus::SERVICE_UNAVAILABLE, "offline").into_response();
        }
        Json(json!({"issue":s.issue.lock().await.clone()})).into_response()
    }
    async fn editor(State(s): State<MockState>) -> Response {
        (
            [(header::SET_COOKIE, "edit_session=yes; Path=/")],
            s.form.lock().await.clone(),
        )
            .into_response()
    }
    async fn save(
        State(s): State<MockState>,
        headers: HeaderMap,
        Form(form): Form<HashMap<String, String>>,
    ) -> Response {
        assert!(
            headers[header::COOKIE]
                .to_str()
                .unwrap()
                .contains("edit_session=yes")
        );
        assert_eq!(form["authenticity_token"], "fixture&csrf");
        assert_eq!(form["_method"], "put");
        assert_eq!(form["issue[lock_version]"], "4");
        s.writes.lock().await.push(form.clone());
        if s.reject_write.load(Ordering::SeqCst) {
            return (
                HttpStatus::UNPROCESSABLE_ENTITY,
                "<div id='errorExplanation'><ul><li>Required custom field missing</li></ul></div>",
            )
                .into_response();
        }
        let mut issue = s.issue.lock().await;
        if let Some(status) = form.get("issue[status_id]") {
            issue.status = NamedId {
                id: status.parse().unwrap(),
                name: "Resolved".into(),
            };
        }
        if let Some(done) = form.get("issue[done_ratio]") {
            issue.done_ratio = done.parse().unwrap();
        }
        if let Some(subject) = form.get("issue[subject]") {
            issue.subject.clone_from(subject);
        }
        (HttpStatus::FOUND, [(header::LOCATION, "/issues/11")]).into_response()
    }
    async fn entries(
        State(s): State<MockState>,
        Query(query): Query<HashMap<String, String>>,
        headers: HeaderMap,
    ) -> Response {
        if !authorized(&s, &headers) {
            return HttpStatus::UNAUTHORIZED.into_response();
        }
        s.queries.lock().await.push(query.clone());
        let offset: usize = query["offset"].parse().unwrap();
        let all = [
            (1, "2026-02-01", 42, 5.0),
            (2, "2026-02-01", 42, 3.0),
            (3, "2026-02-02", 99, 8.0),
            (4, "2026-01-31", 42, 4.0),
            (5, "2026-02-02", 42, 7.5),
        ];
        let values: Vec<Value> = all.iter().skip(offset).take(2).map(|(id,date,user,hours)| json!({"id":id,"spent_on":date,"hours":hours,"user":{"id":user,"name":"User"},"project":{"id":1,"name":"Demo"},"issue":{"id":11},"comments":if *id == 5 { Value::Null } else { json!("Test") }})).collect();
        Json(json!({"time_entries":values,"total_count":all.len(),"offset":offset,"limit":2}))
            .into_response()
    }
    async fn api_key(State(s): State<MockState>) -> String {
        s.key_reads.fetch_add(1, Ordering::SeqCst);
        format!(
            "<h2>API access key</h2><div class='box'><pre>{}</pre></div>",
            s.key.lock().unwrap()
        )
    }
    async fn time_form(Path(id): Path<u32>) -> Response {
        if id == 12 {
            return HttpStatus::FORBIDDEN.into_response();
        }
        "<form><select name='time_entry[activity_id]'><option value=''>--- Please select ---</option><option value='8'>Design</option><option value='9' selected>Development</option></select></form>".into_response()
    }
    async fn create_entry(
        State(s): State<MockState>,
        headers: HeaderMap,
        Json(body): Json<Value>,
    ) -> Response {
        if !authorized(&s, &headers) {
            return HttpStatus::UNAUTHORIZED.into_response();
        }
        s.logs.lock().await.push(body.clone());
        let log = &body["time_entry"];
        match log["comments"].as_str().unwrap() {
            "reject" => (
                HttpStatus::UNPROCESSABLE_ENTITY,
                Json(json!({"errors":["Activity is invalid"]})),
            )
                .into_response(),
            "broken" => HttpStatus::BAD_GATEWAY.into_response(),
            "unreadable" => (HttpStatus::CREATED, "").into_response(),
            _ => (
                HttpStatus::CREATED,
                Json(json!({"time_entry":{"id":70,"spent_on":log["spent_on"],"hours":log["hours"],"user":{"id":42,"name":"User"},"project":{"id":1,"name":"Demo"},"issue":{"id":log["issue_id"]},"activity":{"id":9,"name":"Development"},"comments":log["comments"]}})),
            )
                .into_response(),
        }
    }
    let state = MockState {
        issue: Arc::new(Mutex::new(demo_issue())),
        form: Arc::new(Mutex::new(FORM.into())),
        writes: Default::default(),
        queries: Default::default(),
        fail_reload: Default::default(),
        reject_write: Default::default(),
        key: Arc::new(std::sync::Mutex::new(KEY.into())),
        key_reads: Default::default(),
        logs: Default::default(),
        api_disabled: Default::default(),
    };
    let router = Router::new()
        .route("/issues/{id}", get(detail).post(save))
        .route("/issues/{id}/edit", get(editor))
        .route("/time_entries.json", get(entries).post(create_entry))
        .route("/issues/{id}/time_entries/new", get(time_form))
        .route("/my/api_key", get(api_key))
        .route(
            "/my/account",
            get(|| async { "<div id='loggedas'><a href='/users/42'>demo</a></div>" }),
        )
        .with_state(state.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let session = RedmineSession::new(
        Url::parse(&format!("http://{}/", listener.local_addr().unwrap())).unwrap(),
    )
    .unwrap();
    let task = tokio::spawn(async {
        axum::serve(listener, router).await.unwrap();
    });
    Mock {
        state,
        session,
        task,
    }
}

#[test]
fn validates_dates_and_editor_permissions() {
    assert_eq!(month_range("2024-02").unwrap().1, "2024-02-29");
    assert_eq!(month_range("2100-02").unwrap().1, "2100-02-28");
    for month in ["2026-13", "2026-00", "bad", "ééééx", "1899-01"] {
        assert!(month_range(month).is_err());
    }
    let editable = parse_editor(FORM, demo_issue()).unwrap();
    assert_eq!(editable.editor.lock_version, "4");
    assert_eq!(editable.editor.fields.len(), 5);
    assert_eq!(editable.editor.fields[0].label, "Subject");
    assert_eq!(editable.editor.fields[0].values, vec!["Task & test"]);
    assert_eq!(editable.editor.fields[1].options.len(), 2);
    assert!(editable.editor.fields[4].multiple);
    assert_eq!(
        parse_editor("<h1>View only</h1>", demo_issue())
            .err()
            .unwrap()
            .code,
        ErrorCode::PermissionDenied
    );
}

#[tokio::test]
async fn paginates_actual_page_size_and_limits_to_own_selected_month() {
    let mock = mock().await;
    let month = mock.session.calendar_month("2026-02").await.unwrap();
    assert_eq!(
        month.entries.iter().map(|e| e.id).collect::<Vec<_>>(),
        vec![1, 2, 5]
    );
    let queries = mock.state.queries.lock().await;
    assert_eq!(queries.len(), 3);
    assert_eq!(queries[0]["from"], "2026-02-01");
    assert_eq!(queries[0]["to"], "2026-02-28");
    assert_eq!(queries[0]["user_id"], "42");
    assert_eq!(queries[1]["offset"], "2");
    assert_eq!(queries[2]["offset"], "4");
}

#[tokio::test]
async fn completes_using_actual_workflow_and_skips_complete_issues() {
    let mock = mock().await;
    let result = mock.session.complete_issue(11).await.unwrap();
    assert!(result.updated);
    assert!(result.warning.is_none());
    assert_eq!(result.issue.unwrap().status.id, 77);
    let writes = mock.state.writes.lock().await;
    assert_eq!(writes.len(), 1);
    assert_eq!(writes[0]["issue[status_id]"], "77");
    assert_eq!(writes[0]["issue[done_ratio]"], "100");
    assert!(!writes[0].contains_key("issue[subject]"));
    drop(writes);
    assert!(!mock.session.complete_issue(11).await.unwrap().updated);
    assert_eq!(mock.state.writes.lock().await.len(), 1);
}

#[tokio::test]
async fn completion_changes_only_incorrect_fields_and_rejects_unsupported_workflow() {
    let mock = mock().await;
    mock.state.issue.lock().await.done_ratio = 100;
    mock.session.complete_issue(11).await.unwrap();
    assert!(!mock.state.writes.lock().await[0].contains_key("issue[done_ratio]"));
    let mock = self::mock().await;
    mock.state.issue.lock().await.status.name = "Resolved".into();
    mock.session.complete_issue(11).await.unwrap();
    assert!(!mock.state.writes.lock().await[0].contains_key("issue[status_id]"));
    let mock = self::mock().await;
    *mock.state.form.lock().await = FORM.replace("Resolved", "Review");
    assert_eq!(
        mock.session.complete_issue(11).await.unwrap_err().code,
        ErrorCode::ValidationFailed
    );
    assert!(mock.state.writes.lock().await.is_empty());
}

#[tokio::test]
async fn stale_or_forbidden_updates_never_write() {
    let mock = mock().await;
    let input = |key: &str, value: &str, lock: &str| IssueUpdate {
        lock_version: lock.into(),
        changes: vec![FieldChange {
            key: key.into(),
            values: vec![value.into()],
        }],
    };
    assert_eq!(
        mock.session
            .update_issue(11, &input("issue[subject]", "New", "3"))
            .await
            .unwrap_err()
            .code,
        ErrorCode::Conflict
    );
    for (key, value) in [
        ("issue[admin]", "yes"),
        ("issue[status_id]", "99"),
        ("issue[done_ratio]", "101"),
        ("issue[subject]", ""),
    ] {
        assert!(
            mock.session
                .update_issue(11, &input(key, value, "4"))
                .await
                .is_err()
        );
    }
    assert!(mock.state.writes.lock().await.is_empty());
    mock.session
        .update_issue(11, &input("issue[subject]", "Renamed", "4"))
        .await
        .unwrap();
    assert_eq!(mock.state.issue.lock().await.subject, "Renamed");
}

#[tokio::test]
async fn failed_validation_and_post_save_reload_are_distinct() {
    let mock = mock().await;
    mock.state.reject_write.store(true, Ordering::SeqCst);
    let error = mock.session.complete_issue(11).await.unwrap_err();
    assert_eq!(error.code, ErrorCode::ValidationFailed);
    assert!(error.message.contains("Required custom field"));
    assert!(mock.session.profile().await.is_ok());
    let mock = self::mock().await;
    mock.state.fail_reload.store(true, Ordering::SeqCst);
    let result = mock.session.complete_issue(11).await.unwrap();
    assert!(result.updated);
    assert!(result.issue.is_none());
    assert!(result.warning.is_some());
    assert_eq!(mock.state.writes.lock().await.len(), 1);
}

#[tokio::test]
async fn json_uses_own_api_key_once_refreshes_after_reset_and_keeps_session() {
    let mock = mock().await;
    let (month, issue) = tokio::join!(
        mock.session.calendar_month("2026-02"),
        mock.session.issue(11)
    );
    assert_eq!(month.unwrap().entries[2].comments, "");
    assert!(issue.is_ok());
    assert_eq!(mock.state.key_reads.load(Ordering::SeqCst), 1);

    *mock.state.key.lock().unwrap() = KEY.replace('0', "f");
    assert!(mock.session.issue(11).await.is_ok());
    assert_eq!(mock.state.key_reads.load(Ordering::SeqCst), 2);

    mock.state.api_disabled.store(true, Ordering::SeqCst);
    let error = mock.session.issue(11).await.unwrap_err();
    assert_eq!(error.code, ErrorCode::PermissionDenied);
    assert!(mock.session.profile().await.is_ok());
}

#[test]
fn api_key_page_without_a_key_is_rejected() {
    assert!(parse_api_key("<pre>not a key</pre>").is_none());
    assert_eq!(
        parse_api_key(&format!("<pre>\n {KEY} </pre>"))
            .unwrap()
            .as_str(),
        KEY
    );
}

#[tokio::test]
async fn logs_time_once_with_project_activities_and_distinct_failures() {
    let mock = mock().await;
    let form = mock.session.time_log_form(11).await.unwrap();
    assert_eq!(form.activities.len(), 2);
    assert_eq!(form.default_activity.as_deref(), Some("9"));
    assert_eq!(
        mock.session.time_log_form(12).await.unwrap_err().code,
        ErrorCode::PermissionDenied
    );

    let input = |spent_on: &str, hours: f64, comments: &str| TimeLogInput {
        spent_on: spent_on.into(),
        hours,
        activity_id: 9,
        comments: comments.into(),
    };
    for bad in [
        input("2026-02-29", 1.0, ""),
        input("2026-02-1é", 1.0, ""),
        input("2026-02-03", 0.0, ""),
        input("2026-02-03", 24.5, ""),
        input("2026-02-03", f64::NAN, ""),
    ] {
        assert!(mock.session.log_time(11, &bad).await.is_err());
    }
    assert!(mock.state.logs.lock().await.is_empty());

    // A key reset mid-session is recovered without logging twice.
    mock.session.issue(11).await.unwrap();
    *mock.state.key.lock().unwrap() = KEY.replace('0', "f");
    let saved = mock
        .session
        .log_time(11, &input("2026-02-03", 1.5, " Fix "))
        .await
        .unwrap();
    assert_eq!(saved.entry.unwrap().hours, 1.5);
    assert_eq!(
        *mock.state.logs.lock().await,
        vec![
            json!({"time_entry":{"issue_id":11,"spent_on":"2026-02-03","hours":1.5,"activity_id":9,"comments":"Fix"}})
        ]
    );

    let error = mock
        .session
        .log_time(11, &input("2026-02-03", 1.0, "reject"))
        .await
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::ValidationFailed);
    assert_eq!(error.message, "Activity is invalid");
    let error = mock
        .session
        .log_time(11, &input("2026-02-03", 1.0, "broken"))
        .await
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::UpstreamUnavailable);
    assert_eq!(mock.state.logs.lock().await.len(), 3, "never retried");
    let saved = mock
        .session
        .log_time(11, &input("2026-02-03", 1.0, "unreadable"))
        .await
        .unwrap();
    assert!(saved.entry.is_none());
}
