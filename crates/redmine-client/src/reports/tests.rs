use super::*;
use axum::{
    Json, Router,
    extract::{RawQuery, State},
    routing::get,
};
use serde_json::json;
use std::sync::{Arc, Mutex};

type Queries = Arc<Mutex<Vec<Vec<(String, String)>>>>;

const OPTIONS: &str = r#"<select id="columns"><option value="year">Year</option><option value="month" selected>Month</option></select>
<select id="criterias"><option value=""></option><option value="project">Project</option><option value="cf_7">Team</option></select>
<script>var operatorByType = {"list":["=","!"]};
var availableFilters = {"spent_on":{"type":"date_past","name":"Date"},"user_id":{"type":"list","name":"User","remote":true},"activity_id":{"type":"list","name":"Activity","values":[["Dev }; \"x\"","9"],["Design","8","active"]]},"cf_7":{"type":"list","name":"Team","values":["MB","BE"]},"bad key":{"type":"list","name":"Bad"}};
var labelDayPlural = "days";</script>"#;
const REPORT: &str = r#"<select id="columns"></select><table id="time-report"><thead><tr><th>Project</th><th class="period">2026-11</th><th class="period">2026-12</th><th class="total">Total time</th></tr></thead>
<tbody><tr class="last-level"><td class="name">Hub &amp; Agent</td><td class="hours"></td><td class="hours"><span class="hours-int">2</span><span class="hours-dec">:30</span></td><td class="hours">2:30</td></tr>
<tr class="total"><td>Total time</td><td class="hours"></td><td class="hours">2:30</td><td class="hours">2:30</td></tr></tbody></table>"#;

async fn mock() -> (RedmineSession, Queries, tokio::task::JoinHandle<()>) {
    async fn report(State(queries): State<Queries>, RawQuery(query): RawQuery) -> String {
        let Some(query) = query else {
            return OPTIONS.into();
        };
        queries.lock().unwrap().push(
            url::form_urlencoded::parse(query.as_bytes())
                .into_owned()
                .collect(),
        );
        format!("<html><body>{REPORT}</body></html>")
    }
    let queries: Queries = Default::default();
    let app = Router::new()
        .route("/time_entries/report", get(report))
        .route(
            "/queries/filter",
            get(|| async { Json(json!([["<< me >>", "me"], ["Demo", 42, "active"]])) }),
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
fn query(filters: Vec<ReportCondition>) -> ReportQuery {
    ReportQuery {
        columns: "month".into(),
        criterion: "project".into(),
        filters,
    }
}

#[tokio::test]
async fn reads_options_and_sends_the_filters_as_redmine_expects() {
    let (session, queries, task) = mock().await;
    let options = session.report_options().await.unwrap();
    assert_eq!(options.columns.len(), 2);
    assert_eq!(options.criteria.len(), 2);
    assert_eq!(options.filters.len(), 4);
    let filter = |key: &str| options.filters.iter().find(|f| f.key == key).unwrap();
    assert!(filter("user_id").remote);
    assert_eq!(filter("activity_id").options[0].label, "Dev }; \"x\"");
    assert_eq!(filter("activity_id").options[1].value, "8");
    assert_eq!(filter("cf_7").options[0].value, "MB");
    let users = session.report_filter_options("user_id").await.unwrap();
    assert_eq!(users[1].value, "42");
    assert!(session.report_filter_options("../x").await.is_err());

    let report = session
        .time_report(&query(vec![
            condition("spent_on", "><", &["2026-12-01", "2026-12-31"]),
            condition("user_id", "=", &["me"]),
            condition("cf_7", "*", &[]),
        ]))
        .await
        .unwrap();
    assert_eq!(report.rows[0].name, "Hub & Agent");
    assert_eq!(report.rows[0].hours, ["", "2:30", "2:30"]);
    assert_eq!(report.totals, ["", "2:30", "2:30"]);
    let expected = [
        ("set_filter", "1"),
        ("columns", "month"),
        ("criteria[]", "project"),
        ("f[]", "spent_on"),
        ("op[spent_on]", "><"),
        ("v[spent_on][]", "2026-12-01"),
        ("v[spent_on][]", "2026-12-31"),
        ("f[]", "user_id"),
        ("op[user_id]", "="),
        ("v[user_id][]", "me"),
        ("f[]", "cf_7"),
        ("op[cf_7]", "*"),
        ("f[]", ""),
    ]
    .map(|(key, value)| (key.to_owned(), value.to_owned()));
    assert_eq!(*queries.lock().unwrap(), vec![expected.to_vec()]);
    task.abort();
}

#[test]
fn incomplete_or_unknown_filters_are_rejected() {
    assert!(validate_report(&query(vec![])).is_ok());
    assert!(validate_report(&query(vec![condition("spent_on", "lm", &[])])).is_ok());
    for bad in [
        condition("spent_on", "><", &["2026-12-31", "2026-12-01"]),
        condition("spent_on", "=", &["2026-02-30"]),
        condition("user_id", "=", &[]),
        condition("user_id", "=", &[" "]),
        condition("user_id", "*", &["me"]),
        condition("user_id", "drop", &["me"]),
        condition("user]", "=", &["me"]),
    ] {
        assert!(validate_report(&query(vec![bad])).is_err());
    }
    let twice = condition("user_id", "=", &["me"]);
    assert!(validate_report(&query(vec![twice.clone(), twice])).is_err());
}

#[test]
fn empty_reports_differ_from_errors_and_unknown_pages() {
    assert!(parse_report(OPTIONS).unwrap().rows.is_empty());
    let error =
        parse_report("<div id='errorExplanation'><li>User cannot be blank</li></div>").unwrap_err();
    assert_eq!(error.code, ErrorCode::ValidationFailed);
    assert_eq!(error.message, "User cannot be blank");
    for page in [
        "<h1>Home</h1>".to_owned(),
        REPORT.replacen("<td class=\"hours\"></td>", "", 1),
    ] {
        assert_eq!(
            parse_report(&page).unwrap_err().code,
            ErrorCode::UnexpectedResponse
        );
    }
    assert!(parse_options("<h1>Home</h1>").is_err());
}
