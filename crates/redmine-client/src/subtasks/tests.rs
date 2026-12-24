use super::*;
use axum::{
    Form, Json, Router,
    extract::{Path, Query, State},
    http::{StatusCode as HttpStatus, header},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use serde_json::json;
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};

const KEY: &str = "0123456789abcdef0123456789abcdef01234567";
type Writes = Arc<Mutex<Vec<Vec<(String, String)>>>>;

struct Mock {
    session: RedmineSession,
    writes: Writes,
    task: tokio::task::JoinHandle<()>,
}
impl Drop for Mock {
    fn drop(&mut self) {
        self.task.abort();
    }
}

async fn new_form(Query(query): Query<HashMap<String, String>>) -> String {
    assert_eq!(query[PARENT], "11");
    let subtask = query.get(TRACKER).is_some_and(|id| id == "5");
    let (task, sub, parent) = if subtask {
        (
            "",
            "selected",
            "<input name='issue[parent_issue_id]' value='11'>",
        )
    } else {
        ("selected", "", "")
    };
    // Redmine marks required fields in the label, not on the input.
    format!(
        "<form id='issue-form'><input type='hidden' name='authenticity_token' value='csrf&amp;new'>
        <select name='issue[tracker_id]'><option value='3' {task}>Task</option><option value='5' {sub}>Sub Task</option></select>
        <label for='s'>Subject<span class='required'> *</span></label><input id='s' name='issue[subject]' value=''>
        <label for='p'>Priority</label><select id='p' name='issue[priority_id]'><option value='1'>Low</option><option value='2' selected>Normal</option></select>
        <label for='c'>Team<span class='required'> *</span></label><select id='c' name='issue[custom_field_values][12]'><option value=''></option><option value='MB'>MB</option></select>
        <input name='issue[admin]' value='yes'>{parent}</form>"
    )
}

async fn create(State(writes): State<Writes>, Form(form): Form<Vec<(String, String)>>) -> Response {
    let subject = form
        .iter()
        .find(|(key, _)| key == "issue[subject]")
        .unwrap()
        .1
        .clone();
    writes.lock().unwrap().push(form);
    match subject.as_str() {
        "reject" => {
            "<div id='errorExplanation'><ul><li>Due date is invalid</li></ul></div>".into_response()
        }
        "broken" => HttpStatus::BAD_GATEWAY.into_response(),
        "unread" => (HttpStatus::FOUND, [(header::LOCATION, "/issues/99")]).into_response(),
        _ => (HttpStatus::FOUND, [(header::LOCATION, "/issues/70")]).into_response(),
    }
}

async fn issue(Path(id): Path<String>) -> Response {
    let id: u32 = id.trim_end_matches(".json").parse().unwrap();
    if id == 99 {
        return HttpStatus::SERVICE_UNAVAILABLE.into_response();
    }
    Json(json!({"issue":{"id":id,"subject":"Demo","project":{"id":1,"name":"Demo"},"tracker":{"id":3,"name":"Task"},"status":{"id":1,"name":"New"},"done_ratio":0,"parent":{"id":11},"spent_hours":0.0}}))
        .into_response()
}

async fn mock() -> Mock {
    let writes: Writes = Default::default();
    let app = Router::new()
        .route("/my/api_key", get(|| async { format!("<pre>{KEY}</pre>") }))
        .route("/issues/{id}", get(issue))
        .route("/projects/1/issues/new", get(new_form))
        .route("/projects/1/issues", post(create))
        .with_state(writes.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let session = RedmineSession::new(
        Url::parse(&format!("http://{}/", listener.local_addr().unwrap())).unwrap(),
    )
    .unwrap();
    let task = tokio::spawn(async {
        axum::serve(listener, app).await.unwrap();
    });
    Mock {
        session,
        writes,
        task,
    }
}

fn input(tracker_id: u32, values: &[(&str, &str)]) -> SubtaskInput {
    SubtaskInput {
        tracker_id,
        changes: values
            .iter()
            .map(|(key, value)| FieldChange {
                key: (*key).into(),
                values: vec![(*value).into()],
            })
            .collect(),
    }
}
const TEAM: (&str, &str) = ("issue[custom_field_values][12]", "MB");

#[tokio::test]
async fn form_reads_trackers_required_marks_and_parent_permission() {
    let mock = mock().await;
    let form = mock.session.subtask_form(11, None).await.unwrap();
    assert_eq!((form.tracker_id, form.parent_allowed), (3, false));
    assert_eq!(form.trackers.len(), 2);
    let form = mock.session.subtask_form(11, Some(5)).await.unwrap();
    assert_eq!((form.tracker_id, form.parent_allowed), (5, true));
    assert_eq!(
        form.fields.iter().map(|f| f.required).collect::<Vec<_>>(),
        [true, false, true]
    );
    assert_eq!(form.fields[0].label, "Subject");
}

#[tokio::test]
async fn creates_once_with_parent_and_form_defaults() {
    let mock = mock().await;
    let saved = mock
        .session
        .create_subtask(11, &input(5, &[("issue[subject]", "New"), TEAM]))
        .await
        .unwrap();
    assert_eq!(saved.id, 70);
    assert_eq!(saved.task.unwrap().parent.unwrap().id, 11);
    let expected = [
        ("authenticity_token", "csrf&new"),
        (TRACKER, "5"),
        (PARENT, "11"),
        ("issue[subject]", "New"),
        ("issue[priority_id]", "2"),
        TEAM,
    ]
    .map(|(key, value)| (key.to_owned(), value.to_owned()));
    assert_eq!(*mock.writes.lock().unwrap(), vec![expected.to_vec()]);
}

#[tokio::test]
async fn invalid_input_never_writes_and_failures_are_never_retried() {
    let mock = mock().await;
    for bad in [
        input(3, &[("issue[subject]", "No parent"), TEAM]),
        input(9, &[("issue[subject]", "Unknown tracker"), TEAM]),
        input(5, &[("issue[subject]", " "), TEAM]),
        input(5, &[("issue[subject]", "No team")]),
        input(5, &[("issue[subject]", "x"), TEAM, ("issue[admin]", "no")]),
        input(5, &[("issue[subject]", "x"), TEAM, (TRACKER, "3")]),
        input(5, &[("issue[subject]", "x"), TEAM, (PARENT, "12")]),
    ] {
        let error = mock.session.create_subtask(11, &bad).await.unwrap_err();
        assert_eq!(error.code, ErrorCode::ValidationFailed);
    }
    assert!(mock.writes.lock().unwrap().is_empty());

    let create = |subject| {
        let input = input(5, &[("issue[subject]", subject), TEAM]);
        let session = &mock.session;
        async move { session.create_subtask(11, &input).await }
    };
    let error = create("reject").await.unwrap_err();
    assert_eq!(error.code, ErrorCode::ValidationFailed);
    assert_eq!(error.message, "Due date is invalid");
    let error = create("broken").await.unwrap_err();
    assert_eq!(error.code, ErrorCode::UpstreamUnavailable);
    let saved = create("unread").await.unwrap();
    assert_eq!(saved.id, 99);
    assert!(saved.task.is_none());
    assert_eq!(mock.writes.lock().unwrap().len(), 3);
}
