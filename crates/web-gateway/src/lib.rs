use axum::{
    Json, Router,
    extract::{ConnectInfo, DefaultBodyLimit, Path, Query, Request, State},
    http::{HeaderMap, HeaderValue, Method, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use redmine_client::RedmineSession;
use redmine_core::{ApiError, AuthStatus, ErrorCode, LoginInput, REDMINE_URL, validate_login};
use redmine_core::{CalendarMonth, CompletionResult, Issue, IssueEditor, IssueSave, IssueUpdate};
use redmine_core::{ExplorerData, ExplorerQuery, ProjectItem, ProjectTaskQuery, business_error};
use redmine_core::{FieldOption, ReportOptions, ReportQuery, TimeReport};
use redmine_core::{IssueLookup, TeamEntries, TeamQuery};
use redmine_core::{SubtaskForm, SubtaskInput, SubtaskSave};
use redmine_core::{TaskOptions, TaskPage, TaskQuery};
use redmine_core::{TimeLogForm, TimeLogInput, TimeLogSave};
use std::{
    collections::HashMap,
    net::{IpAddr, Ipv6Addr, SocketAddr},
    sync::Arc,
    time::{Duration, Instant},
};
use tokio::sync::Mutex;
use uuid::Uuid;

const COOKIE: &str = "reskin_session";
const SESSION_TTL: Duration = Duration::from_secs(8 * 60 * 60);
const LOGIN_WINDOW: Duration = Duration::from_secs(60);
// Set by deploy/cloudflare/worker.mjs; trusted only together with the shared secret.
const PROXY_CLIENT_IP: &str = "x-reskin-client-ip";
const PROXY_SECRET: &str = "x-reskin-proxy-secret";

struct StoredSession {
    client: Arc<RedmineSession>,
    expires_at: Instant,
}

struct Attempts {
    started: Instant,
    count: u32,
}

#[derive(Clone)]
pub struct AppState {
    origin: String,
    secure_cookie: bool,
    proxy_secret: Option<Arc<str>>,
    sessions: Arc<Mutex<HashMap<String, StoredSession>>>,
    attempts: Arc<Mutex<HashMap<IpAddr, Attempts>>>,
    #[cfg(test)]
    test_upstream: Option<url::Url>,
}

impl AppState {
    pub fn new(origin: String) -> Result<Self, &'static str> {
        let url = url::Url::parse(&origin).map_err(|_| "PUBLIC_ORIGIN must be an absolute URL")?;
        let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
        if url.origin().ascii_serialization() != origin
            || !url.username().is_empty()
            || url.password().is_some()
            || !(url.scheme() == "https" || (url.scheme() == "http" && local))
        {
            return Err(
                "PUBLIC_ORIGIN must be an HTTPS origin, or HTTP localhost for development; no trailing slash",
            );
        }
        Ok(Self {
            secure_cookie: url.scheme() == "https",
            origin,
            proxy_secret: None,
            sessions: Default::default(),
            attempts: Default::default(),
            #[cfg(test)]
            test_upstream: None,
        })
    }

    /// Lets the Pages Worker report the real client address behind a shared Tunnel connection.
    pub fn with_proxy_secret(mut self, secret: &str) -> Result<Self, &'static str> {
        if secret.len() < 32 || !secret.bytes().all(|byte| byte.is_ascii_graphic()) {
            return Err("GATEWAY_PROXY_SECRET must be at least 32 ASCII characters without spaces");
        }
        self.proxy_secret = Some(secret.into());
        Ok(self)
    }

    fn client_address(&self, peer: IpAddr, headers: &HeaderMap) -> IpAddr {
        let trusted = self
            .proxy_secret
            .as_deref()
            .zip(headers.get(PROXY_SECRET))
            .is_some_and(|(expected, given)| same_secret(expected.as_bytes(), given.as_bytes()));
        let reported = headers
            .get(PROXY_CLIENT_IP)
            .and_then(|value| value.to_str().ok()?.parse::<IpAddr>().ok());
        match reported {
            Some(address) if trusted => throttle_key(address),
            _ => throttle_key(peer),
        }
    }

    fn new_client(&self) -> Result<RedmineSession, ApiError> {
        #[cfg(test)]
        if let Some(base) = &self.test_upstream {
            return RedmineSession::test_server(base.clone());
        }
        RedmineSession::company()
    }

    async fn login_permitted(&self, address: IpAddr) -> bool {
        let now = Instant::now();
        let mut attempts = self.attempts.lock().await;
        attempts.retain(|_, item| now.duration_since(item.started) < LOGIN_WINDOW);
        if attempts.len() >= 4096 && !attempts.contains_key(&address) {
            return false;
        }
        let entry = attempts.entry(address).or_insert(Attempts {
            started: now,
            count: 0,
        });
        entry.count += 1;
        entry.count <= 10
    }

    async fn session(&self, headers: &HeaderMap) -> Option<Arc<RedmineSession>> {
        let mut sessions = self.sessions.lock().await;
        sessions.retain(|_, entry| entry.expires_at > Instant::now());
        sessions
            .get(session_id(headers)?)
            .map(|entry| entry.client.clone())
    }

    async fn remove(&self, headers: &HeaderMap) {
        if let Some(id) = session_id(headers) {
            self.sessions.lock().await.remove(id);
        }
    }

    fn cookie(&self, id: &str, max_age: u64) -> HeaderValue {
        let secure = if self.secure_cookie { "; Secure" } else { "" };
        HeaderValue::from_str(&format!(
            "{COOKIE}={id}; Path=/; HttpOnly; SameSite=Strict; Max-Age={max_age}{secure}"
        ))
        .unwrap()
    }
}

// Compares every byte so response time does not reveal how much of a guess is right.
fn same_secret(expected: &[u8], given: &[u8]) -> bool {
    expected.len() == given.len()
        && expected
            .iter()
            .zip(given)
            .fold(0, |difference, (a, b)| difference | (a ^ b))
            == 0
}

// One IPv6 customer usually owns a whole /64, so count that network as one client.
fn throttle_key(address: IpAddr) -> IpAddr {
    match address.to_canonical() {
        IpAddr::V6(v6) => Ipv6Addr::from_bits(v6.to_bits() & (u128::MAX << 64)).into(),
        v4 => v4,
    }
}

pub struct HttpError(pub ApiError);

impl From<ApiError> for HttpError {
    fn from(error: ApiError) -> Self {
        Self(error)
    }
}

impl IntoResponse for HttpError {
    fn into_response(self) -> Response {
        let status = match self.0.code {
            ErrorCode::ValidationFailed => StatusCode::UNPROCESSABLE_ENTITY,
            ErrorCode::Conflict => StatusCode::CONFLICT,
            ErrorCode::InvalidInput => StatusCode::BAD_REQUEST,
            ErrorCode::InvalidCredentials | ErrorCode::SessionExpired => StatusCode::UNAUTHORIZED,
            ErrorCode::PermissionDenied | ErrorCode::InvalidOrigin => StatusCode::FORBIDDEN,
            ErrorCode::TwoFactorRequired => StatusCode::UNPROCESSABLE_ENTITY,
            ErrorCode::RateLimited => StatusCode::TOO_MANY_REQUESTS,
            ErrorCode::UpstreamUnavailable | ErrorCode::UnexpectedResponse => {
                StatusCode::BAD_GATEWAY
            }
        };
        let mut response = (status, Json(self.0)).into_response();
        if status == StatusCode::TOO_MANY_REQUESTS {
            response
                .headers_mut()
                .insert(header::RETRY_AFTER, HeaderValue::from_static("60"));
        }
        response
    }
}

pub fn api_router(state: AppState) -> Router {
    Router::new()
        .route("/api/health", get(|| async { Json(serde_health()) }))
        .route("/api/auth/me", get(me))
        .route("/api/auth/login", post(login))
        .route("/api/auth/logout", post(logout))
        .route("/api/calendar", get(calendar))
        .route("/api/team", post(team_entries))
        .route("/api/team/options", get(team_options))
        .route("/api/team/issues", post(team_issues))
        .route("/api/reports/time", post(time_report))
        .route("/api/reports/time/options", get(report_options))
        .route(
            "/api/reports/time/options/{key}",
            get(report_filter_options),
        )
        .route("/api/tasks", post(tasks))
        .route("/api/tasks/options", get(task_options))
        .route("/api/tasks/options/{key}", get(task_filter_options))
        .route("/api/issues/{id}", get(issue).patch(update_issue))
        .route("/api/issues/{id}/editor", get(issue_editor))
        .route("/api/issues/{id}/complete", post(complete_issue))
        .route(
            "/api/issues/{id}/time-log",
            get(time_log_form).post(log_time),
        )
        .route(
            "/api/issues/{id}/subtasks",
            get(subtask_form).post(create_subtask),
        )
        .route("/api/projects/explorer", get(explorer))
        .route("/api/projects", get(project_list))
        .route("/api/projects/tasks", post(project_tasks))
        .layer(DefaultBodyLimit::max(128 * 1024))
        .layer(middleware::from_fn_with_state(state.clone(), protect_api))
        .with_state(state)
}

#[derive(serde::Serialize)]
struct Health {
    status: &'static str,
    version: &'static str,
}
fn serde_health() -> Health {
    Health {
        status: "ok",
        version: env!("CARGO_PKG_VERSION"),
    }
}

async fn protect_api(State(state): State<AppState>, request: Request, next: Next) -> Response {
    let mut response = if request.method() != Method::GET
        && request
            .headers()
            .get(header::ORIGIN)
            .and_then(|value| value.to_str().ok())
            != Some(state.origin.as_str())
    {
        HttpError(ApiError::new(ErrorCode::InvalidOrigin)).into_response()
    } else {
        next.run(request).await
    };
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response.headers_mut().insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    response
}

async fn login(
    State(state): State<AppState>,
    ConnectInfo(address): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    input: Result<Json<LoginInput>, axum::extract::rejection::JsonRejection>,
) -> Result<Response, HttpError> {
    if !state
        .login_permitted(state.client_address(address.ip(), &headers))
        .await
    {
        return Err(ApiError::new(ErrorCode::RateLimited).into());
    }
    let Json(input) = input.map_err(|_| ApiError::new(ErrorCode::InvalidInput))?;
    validate_login(&input)?;
    let client = Arc::new(state.new_client()?);
    let profile = client.login(&input).await?;
    drop(input);
    let id = Uuid::new_v4().to_string();
    {
        let mut sessions = state.sessions.lock().await;
        sessions.retain(|_, entry| entry.expires_at > Instant::now());
        if sessions.len() >= 1024 {
            return Err(ApiError::new(ErrorCode::RateLimited).into());
        }
        if let Some(old_id) = session_id(&headers) {
            sessions.remove(old_id);
        }
        sessions.insert(
            id.clone(),
            StoredSession {
                client,
                expires_at: Instant::now() + SESSION_TTL,
            },
        );
    }
    Ok((
        [(header::SET_COOKIE, state.cookie(&id, SESSION_TTL.as_secs()))],
        Json(AuthStatus {
            profile: Some(profile),
            redmine_url: REDMINE_URL.into(),
        }),
    )
        .into_response())
}

async fn me(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<AuthStatus>, HttpError> {
    let profile = if let Some(client) = state.session(&headers).await {
        match client.profile().await {
            Ok(profile) => Some(profile),
            Err(error) => {
                if error.code == ErrorCode::SessionExpired {
                    state.remove(&headers).await;
                }
                return Err(error.into());
            }
        }
    } else {
        None
    };
    Ok(Json(AuthStatus {
        profile,
        redmine_url: REDMINE_URL.into(),
    }))
}

async fn logout(State(state): State<AppState>, headers: HeaderMap) -> Response {
    // Drop this app's upstream jar; keep the user's separate company browser session untouched.
    state.remove(&headers).await;
    (
        [(header::SET_COOKIE, state.cookie("", 0))],
        Json(AuthStatus {
            profile: None,
            redmine_url: REDMINE_URL.into(),
        }),
    )
        .into_response()
}

#[derive(serde::Deserialize)]
struct CalendarQuery {
    month: String,
}

async fn calendar(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<CalendarQuery>,
) -> Result<Json<CalendarMonth>, HttpError> {
    let client = state
        .session(&headers)
        .await
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    session_result(&state, &headers, client.calendar_month(&query.month).await).await
}

async fn session_result<T>(
    state: &AppState,
    headers: &HeaderMap,
    result: Result<T, ApiError>,
) -> Result<Json<T>, HttpError> {
    if result
        .as_ref()
        .is_err_and(|e| e.code == ErrorCode::SessionExpired)
    {
        state.remove(headers).await;
    }
    Ok(Json(result?))
}

async fn report_options(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<ReportOptions>, HttpError> {
    let client = state
        .session(&headers)
        .await
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    session_result(&state, &headers, client.report_options().await).await
}

async fn report_filter_options(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(key): Path<String>,
) -> Result<Json<Vec<FieldOption>>, HttpError> {
    let client = state
        .session(&headers)
        .await
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    session_result(&state, &headers, client.report_filter_options(&key).await).await
}

async fn time_report(
    State(state): State<AppState>,
    headers: HeaderMap,
    input: Result<Json<ReportQuery>, axum::extract::rejection::JsonRejection>,
) -> Result<Json<TimeReport>, HttpError> {
    let client = state
        .session(&headers)
        .await
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    let Json(query) = input.map_err(|_| ApiError::new(ErrorCode::InvalidInput))?;
    session_result(&state, &headers, client.time_report(&query).await).await
}

async fn team_options(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<TaskOptions>, HttpError> {
    let client = state
        .session(&headers)
        .await
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    session_result(&state, &headers, client.team_options().await).await
}

async fn team_entries(
    State(state): State<AppState>,
    headers: HeaderMap,
    input: Result<Json<TeamQuery>, axum::extract::rejection::JsonRejection>,
) -> Result<Json<TeamEntries>, HttpError> {
    let client = state
        .session(&headers)
        .await
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    let Json(query) = input.map_err(|_| ApiError::new(ErrorCode::InvalidInput))?;
    session_result(&state, &headers, client.team_entries(&query).await).await
}

async fn team_issues(
    State(state): State<AppState>,
    headers: HeaderMap,
    input: Result<Json<IssueLookup>, axum::extract::rejection::JsonRejection>,
) -> Result<Json<Vec<Issue>>, HttpError> {
    let client = state
        .session(&headers)
        .await
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    let Json(query) = input.map_err(|_| ApiError::new(ErrorCode::InvalidInput))?;
    session_result(&state, &headers, client.issues(&query).await).await
}

async fn task_options(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<TaskOptions>, HttpError> {
    let client = state
        .session(&headers)
        .await
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    session_result(&state, &headers, client.task_options().await).await
}

async fn task_filter_options(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(key): Path<String>,
) -> Result<Json<Vec<FieldOption>>, HttpError> {
    let client = state
        .session(&headers)
        .await
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    session_result(&state, &headers, client.task_filter_options(&key).await).await
}

async fn tasks(
    State(state): State<AppState>,
    headers: HeaderMap,
    input: Result<Json<TaskQuery>, axum::extract::rejection::JsonRejection>,
) -> Result<Json<TaskPage>, HttpError> {
    let client = state
        .session(&headers)
        .await
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    let Json(query) = input.map_err(|_| ApiError::new(ErrorCode::InvalidInput))?;
    session_result(&state, &headers, client.tasks(&query).await).await
}

async fn issue(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<u32>,
) -> Result<Json<Issue>, HttpError> {
    let client = state
        .session(&headers)
        .await
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    session_result(&state, &headers, client.issue(id).await).await
}

async fn issue_editor(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<u32>,
) -> Result<Json<IssueEditor>, HttpError> {
    let client = state
        .session(&headers)
        .await
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    session_result(&state, &headers, client.issue_editor(id).await).await
}

async fn update_issue(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<u32>,
    input: Result<Json<IssueUpdate>, axum::extract::rejection::JsonRejection>,
) -> Result<Json<IssueSave>, HttpError> {
    let client = state
        .session(&headers)
        .await
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    let Json(input) = input.map_err(|_| ApiError::new(ErrorCode::InvalidInput))?;
    session_result(&state, &headers, client.update_issue(id, &input).await).await
}

async fn complete_issue(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<u32>,
) -> Result<Json<CompletionResult>, HttpError> {
    let client = state
        .session(&headers)
        .await
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    session_result(&state, &headers, client.complete_issue(id).await).await
}

async fn time_log_form(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<u32>,
) -> Result<Json<TimeLogForm>, HttpError> {
    let client = state
        .session(&headers)
        .await
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    session_result(&state, &headers, client.time_log_form(id).await).await
}

async fn log_time(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<u32>,
    input: Result<Json<TimeLogInput>, axum::extract::rejection::JsonRejection>,
) -> Result<Json<TimeLogSave>, HttpError> {
    let client = state
        .session(&headers)
        .await
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    let Json(input) = input.map_err(|_| ApiError::new(ErrorCode::InvalidInput))?;
    session_result(&state, &headers, client.log_time(id, &input).await).await
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct SubtaskParams {
    tracker_id: Option<u32>,
}

async fn subtask_form(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<u32>,
    Query(params): Query<SubtaskParams>,
) -> Result<Json<SubtaskForm>, HttpError> {
    let client = state
        .session(&headers)
        .await
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    let result = client.subtask_form(id, params.tracker_id).await;
    session_result(&state, &headers, result).await
}

async fn create_subtask(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<u32>,
    input: Result<Json<SubtaskInput>, axum::extract::rejection::JsonRejection>,
) -> Result<Json<SubtaskSave>, HttpError> {
    let client = state
        .session(&headers)
        .await
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    let Json(input) = input.map_err(|_| ApiError::new(ErrorCode::InvalidInput))?;
    session_result(&state, &headers, client.create_subtask(id, &input).await).await
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExplorerParams {
    #[serde(default)]
    only_mine: bool,
    #[serde(default)]
    include_inactive: bool,
    created_since: Option<String>,
    /// Comma-separated; an empty value selects no projects.
    project_ids: Option<String>,
}

async fn explorer(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<ExplorerParams>,
) -> Result<Json<ExplorerData>, HttpError> {
    let client = state
        .session(&headers)
        .await
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    let project_ids = params
        .project_ids
        .map(|ids| {
            ids.split(',')
                .filter(|id| !id.is_empty())
                .map(str::parse)
                .collect::<Result<Vec<u32>, _>>()
        })
        .transpose()
        .map_err(|_| business_error(ErrorCode::InvalidInput, "Danh sách dự án không hợp lệ."))?;
    let query = ExplorerQuery {
        only_mine: params.only_mine,
        include_inactive: params.include_inactive,
        created_since: params.created_since,
        project_ids,
    };
    session_result(&state, &headers, client.explorer(&query).await).await
}

async fn project_list(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<ProjectItem>>, HttpError> {
    let client = state
        .session(&headers)
        .await
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    session_result(&state, &headers, client.project_list().await).await
}

async fn project_tasks(
    State(state): State<AppState>,
    headers: HeaderMap,
    input: Result<Json<ProjectTaskQuery>, axum::extract::rejection::JsonRejection>,
) -> Result<Json<TaskPage>, HttpError> {
    let client = state
        .session(&headers)
        .await
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    let Json(query) = input.map_err(|_| ApiError::new(ErrorCode::InvalidInput))?;
    session_result(&state, &headers, client.project_tasks(&query).await).await
}

fn session_id(headers: &HeaderMap) -> Option<&str> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(';'))
        .filter_map(|part| part.trim().split_once('='))
        .find_map(|(name, value)| {
            (name == COOKIE && Uuid::parse_str(value).is_ok()).then_some(value)
        })
}

#[cfg(test)]
mod tests;
