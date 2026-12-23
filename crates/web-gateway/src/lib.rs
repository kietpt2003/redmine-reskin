use axum::{
    Json, Router,
    extract::{ConnectInfo, DefaultBodyLimit, Request, State},
    http::{HeaderMap, HeaderValue, Method, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use redmine_client::RedmineSession;
use redmine_core::{ApiError, AuthStatus, ErrorCode, LoginInput, REDMINE_URL, validate_login};
use std::{
    collections::HashMap,
    net::SocketAddr,
    sync::Arc,
    time::{Duration, Instant},
};
use tokio::sync::Mutex;
use uuid::Uuid;

const COOKIE: &str = "reskin_session";
const SESSION_TTL: Duration = Duration::from_secs(8 * 60 * 60);
const LOGIN_WINDOW: Duration = Duration::from_secs(60);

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
    sessions: Arc<Mutex<HashMap<String, StoredSession>>>,
    attempts: Arc<Mutex<HashMap<std::net::IpAddr, Attempts>>>,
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
            sessions: Default::default(),
            attempts: Default::default(),
            #[cfg(test)]
            test_upstream: None,
        })
    }

    fn new_client(&self) -> Result<RedmineSession, ApiError> {
        #[cfg(test)]
        if let Some(base) = &self.test_upstream {
            return RedmineSession::test_server(base.clone());
        }
        RedmineSession::company()
    }

    async fn login_permitted(&self, address: std::net::IpAddr) -> bool {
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

pub struct HttpError(pub ApiError);

impl From<ApiError> for HttpError {
    fn from(error: ApiError) -> Self {
        Self(error)
    }
}

impl IntoResponse for HttpError {
    fn into_response(self) -> Response {
        let status = match self.0.code {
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
        .layer(DefaultBodyLimit::max(16 * 1024))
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
    if !state.login_permitted(address.ip()).await {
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
