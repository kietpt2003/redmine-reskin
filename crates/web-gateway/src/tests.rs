use super::*;
use axum::{body::Body, http::Request};
use http_body_util::BodyExt;
use tower::ServiceExt;

fn state() -> AppState {
    AppState::new("http://localhost:5173".into()).unwrap()
}

#[tokio::test]
async fn web_login_cookie_rotation_isolation_refresh_and_logout_roundtrip() {
    use axum::{Form, routing::get};
    use std::sync::atomic::{AtomicBool, Ordering};
    let expired = Arc::new(AtomicBool::new(false));
    async fn upstream_login(Form(form): Form<HashMap<String, String>>) -> Response {
        assert_eq!(form["authenticity_token"], "fixture-csrf");
        if form["password"] != "valid" {
            return "<form><input name='password'></form>".into_response();
        }
        (
            StatusCode::FOUND,
            [
                (header::LOCATION, "/my/page"),
                (
                    header::SET_COOKIE,
                    "upstream=authenticated; Path=/; HttpOnly",
                ),
            ],
        )
            .into_response()
    }
    async fn account(State(expired): State<Arc<AtomicBool>>, headers: HeaderMap) -> Response {
        if expired.load(Ordering::SeqCst) || headers.get(header::COOKIE).is_none() {
            return (StatusCode::FOUND, [(header::LOCATION, "/login")]).into_response();
        }
        "<div id='loggedas'><a href='/users/42'>demo.user</a></div>".into_response()
    }
    let upstream = Router::new()
        .route("/login", get(|| async { "<form><input name='authenticity_token' value='fixture-csrf'><input name='password'></form>" }).post(upstream_login))
        .route("/my/account", get(account)).with_state(expired.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let mut state = state();
    state.test_upstream =
        Some(url::Url::parse(&format!("http://{}/", listener.local_addr().unwrap())).unwrap());
    let task = tokio::spawn(async {
        axum::serve(listener, upstream).await.unwrap();
    });
    let app = api_router(state.clone());
    let login_request = |cookie: Option<&str>, password: &str| {
        let mut builder = Request::post("/api/auth/login")
            .header(header::ORIGIN, "http://localhost:5173")
            .header(header::CONTENT_TYPE, "application/json");
        if let Some(cookie) = cookie {
            builder = builder.header(header::COOKIE, cookie);
        }
        let mut request = builder
            .body(Body::from(
                serde_json::json!({"username":"demo.user", "password":password}).to_string(),
            ))
            .unwrap();
        request.extensions_mut().insert(ConnectInfo(
            "127.0.0.1:40000".parse::<SocketAddr>().unwrap(),
        ));
        request
    };
    let response = app
        .clone()
        .oneshot(login_request(None, "valid"))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let first = response.headers()[header::SET_COOKIE]
        .to_str()
        .unwrap()
        .split(';')
        .next()
        .unwrap()
        .to_owned();
    assert!(
        !first.contains("upstream"),
        "Browser must receive only an opaque app session"
    );
    let body = response.into_body().collect().await.unwrap().to_bytes();
    let json: serde_json::Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(json["profile"]["id"], 42);
    assert!(json.get("password").is_none());
    let refresh = app
        .clone()
        .oneshot(
            Request::get("/api/auth/me")
                .header(header::COOKIE, &first)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(refresh.status(), StatusCode::OK);
    assert_eq!(state.sessions.lock().await.len(), 1);
    let anonymous = app
        .clone()
        .oneshot(Request::get("/api/auth/me").body(Body::empty()).unwrap())
        .await
        .unwrap();
    let json: serde_json::Value =
        serde_json::from_slice(&anonymous.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert!(json["profile"].is_null());
    let bad_login = app
        .clone()
        .oneshot(login_request(Some(&first), "wrong"))
        .await
        .unwrap();
    assert_eq!(bad_login.status(), StatusCode::UNAUTHORIZED);
    assert_eq!(
        state.sessions.lock().await.len(),
        1,
        "Failed login must not replace an existing session"
    );
    let response = app
        .clone()
        .oneshot(login_request(Some(&first), "valid"))
        .await
        .unwrap();
    let second = response.headers()[header::SET_COOKIE]
        .to_str()
        .unwrap()
        .split(';')
        .next()
        .unwrap()
        .to_owned();
    assert_ne!(first, second);
    assert_eq!(
        state.sessions.lock().await.len(),
        1,
        "Successful login rotates the old session"
    );
    let old_session = app
        .clone()
        .oneshot(
            Request::get("/api/auth/me")
                .header(header::COOKIE, first)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let json: serde_json::Value =
        serde_json::from_slice(&old_session.into_body().collect().await.unwrap().to_bytes())
            .unwrap();
    assert!(json["profile"].is_null());
    let response = app
        .clone()
        .oneshot(
            Request::post("/api/auth/logout")
                .header(header::ORIGIN, "http://localhost:5173")
                .header(header::COOKIE, &second)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert!(state.sessions.lock().await.is_empty());
    let response = app
        .clone()
        .oneshot(login_request(None, "valid"))
        .await
        .unwrap();
    let third = response.headers()[header::SET_COOKIE]
        .to_str()
        .unwrap()
        .split(';')
        .next()
        .unwrap()
        .to_owned();
    expired.store(true, Ordering::SeqCst);
    let response = app
        .oneshot(
            Request::get("/api/auth/me")
                .header(header::COOKIE, third)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    assert!(state.sessions.lock().await.is_empty());
    task.abort();
}

#[tokio::test]
async fn anonymous_status_does_not_leak_secrets() {
    let response = api_router(state())
        .oneshot(Request::get("/api/auth/me").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()[header::CACHE_CONTROL], "no-store");
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    let value: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
    assert!(value["profile"].is_null());
    assert!(value.get("password").is_none());
    assert!(value.get("cookie").is_none());
}

#[tokio::test]
async fn cross_origin_and_missing_origin_posts_are_rejected() {
    for origin in [
        None,
        Some("https://evil.invalid"),
        Some("http://localhost:5173.evil.invalid"),
    ] {
        let mut request =
            Request::post("/api/auth/login").header(header::CONTENT_TYPE, "application/json");
        if let Some(origin) = origin {
            request = request.header(header::ORIGIN, origin);
        }
        let response = api_router(state())
            .oneshot(request.body(Body::from("{}")).unwrap())
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::FORBIDDEN);
    }
}

#[tokio::test]
async fn invalid_credentials_input_is_rejected_without_upstream() {
    for body in [
        r#"{"username":"","password":"secret"}"#,
        r#"{"username":"a","password":"b","redmineUrl":"https://evil.invalid"}"#,
        "not json",
    ] {
        let mut request = Request::post("/api/auth/login")
            .header(header::ORIGIN, "http://localhost:5173")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(body))
            .unwrap();
        request.extensions_mut().insert(ConnectInfo(
            "127.0.0.1:12345".parse::<SocketAddr>().unwrap(),
        ));
        let response = api_router(state()).oneshot(request).await.unwrap();
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    }
}

#[tokio::test]
async fn logout_revokes_cookie_without_upstream_mutation() {
    let response = api_router(state())
        .oneshot(
            Request::post("/api/auth/logout")
                .header(header::ORIGIN, "http://localhost:5173")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let cookie = response.headers()[header::SET_COOKIE].to_str().unwrap();
    assert!(cookie.contains("HttpOnly"));
    assert!(cookie.contains("SameSite=Strict"));
    assert!(cookie.contains("Max-Age=0"));
    let production = AppState::new("https://redmine-app.example.com".into()).unwrap();
    assert!(
        production
            .cookie("test", 300)
            .to_str()
            .unwrap()
            .contains("; Secure")
    );
}

#[tokio::test]
async fn login_throttle_is_bounded_and_scoped_to_client() {
    let state = state();
    for _ in 0..10 {
        assert!(state.login_permitted("127.0.0.1".parse().unwrap()).await);
    }
    assert!(!state.login_permitted("127.0.0.1".parse().unwrap()).await);
    assert!(state.login_permitted("127.0.0.2".parse().unwrap()).await);
}

#[tokio::test]
async fn tunnel_clients_are_throttled_separately_only_with_the_proxy_secret() {
    const SECRET: &str = "fixture-proxy-secret-0123456789abcdef";
    let app = api_router(state().with_proxy_secret(SECRET).unwrap());
    let login = async |ip: &str, secret: Option<&str>| {
        let mut builder = Request::post("/api/auth/login")
            .header(header::ORIGIN, "http://localhost:5173")
            .header(PROXY_CLIENT_IP, ip);
        if let Some(secret) = secret {
            builder = builder.header(PROXY_SECRET, secret);
        }
        // An unreadable body stops after the throttle, before any upstream request.
        let mut request = builder.body(Body::from("{}")).unwrap();
        request
            .extensions_mut()
            .insert(ConnectInfo(SocketAddr::from(([127, 0, 0, 1], 1234))));
        app.clone().oneshot(request).await.unwrap().status()
    };
    for _ in 0..10 {
        assert_eq!(
            login("203.0.113.1", Some(SECRET)).await,
            StatusCode::BAD_REQUEST
        );
    }
    assert_eq!(
        login("203.0.113.1", Some(SECRET)).await,
        StatusCode::TOO_MANY_REQUESTS
    );
    assert_eq!(
        login("203.0.113.2", Some(SECRET)).await,
        StatusCode::BAD_REQUEST
    );
    // Direct callers cannot invent addresses: they all share the connection's own limit.
    for attempt in 0..10 {
        let secret = (attempt % 2 == 0).then_some("wrong-proxy-secret-0123456789abcdefgh");
        assert_eq!(
            login(&format!("198.51.100.{attempt}"), secret).await,
            StatusCode::BAD_REQUEST
        );
    }
    assert_eq!(
        login("198.51.100.99", None).await,
        StatusCode::TOO_MANY_REQUESTS
    );
    assert_eq!(
        login("203.0.113.3", Some(SECRET)).await,
        StatusCode::BAD_REQUEST
    );
}

#[test]
fn proxy_settings_are_validated_and_ipv6_networks_grouped() {
    assert!(state().with_proxy_secret("short").is_err());
    assert!(state().with_proxy_secret(&" ".repeat(40)).is_err());
    let key = |value: &str| throttle_key(value.parse().unwrap());
    assert_eq!(key("2001:db8:1:2::1"), key("2001:db8:1:2:ffff::9"));
    assert_ne!(key("2001:db8:1:2::1"), key("2001:db8:1:3::1"));
    assert_eq!(key("::ffff:203.0.113.1"), key("203.0.113.1"));
}

#[tokio::test]
async fn expired_session_is_pruned_and_unknown_cookie_ignored() {
    let state = state();
    let id = Uuid::new_v4().to_string();
    state.sessions.lock().await.insert(
        id.clone(),
        StoredSession {
            client: Arc::new(RedmineSession::company().unwrap()),
            expires_at: Instant::now() - Duration::from_secs(1),
        },
    );
    let mut headers = HeaderMap::new();
    headers.insert(
        header::COOKIE,
        HeaderValue::from_str(&format!("unrelated=x; {COOKIE}={id}")).unwrap(),
    );
    assert!(state.session(&headers).await.is_none());
    assert!(state.sessions.lock().await.is_empty());
}

#[test]
fn public_origin_is_exact_and_https_outside_localhost() {
    assert!(AppState::new("http://company.invalid".into()).is_err());
    assert!(AppState::new("https://company.invalid/".into()).is_err());
    assert!(AppState::new("https://company.invalid/app".into()).is_err());
    assert!(AppState::new("https://company.invalid".into()).is_ok());
}

#[tokio::test]
async fn calendar_routes_require_session_and_mutations_require_exact_origin() {
    let app = api_router(state());
    for path in [
        "/api/calendar?month=2026-12",
        "/api/reports/time/options",
        "/api/reports/time/options/user_id",
        "/api/team/options",
        "/api/tasks/options",
        "/api/tasks/options/author_id",
        "/api/issues/11",
        "/api/issues/11/editor",
        "/api/issues/11/time-log",
        "/api/issues/11/subtasks",
        "/api/projects/explorer?onlyMine=true&projectIds=1,2",
        "/api/projects",
    ] {
        let response = app
            .clone()
            .oneshot(Request::get(path).body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED, "{path}");
        assert_eq!(response.headers()[header::CACHE_CONTROL], "no-store");
    }
    for (method, path) in [
        (Method::POST, "/api/reports/time"),
        (Method::POST, "/api/tasks"),
        (Method::POST, "/api/projects/tasks"),
        (Method::POST, "/api/team"),
        (Method::POST, "/api/team/issues"),
        (Method::POST, "/api/issues/11/complete"),
        (Method::POST, "/api/issues/11/time-log"),
        (Method::POST, "/api/issues/11/subtasks"),
        (Method::PATCH, "/api/issues/11"),
    ] {
        for origin in [None, Some("http://untrusted.invalid")] {
            let mut request = Request::builder().method(method.clone()).uri(path);
            if let Some(origin) = origin {
                request = request.header(header::ORIGIN, origin);
            }
            let response = app
                .clone()
                .oneshot(request.body(Body::empty()).unwrap())
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::FORBIDDEN);
        }
        let response = app
            .clone()
            .oneshot(
                Request::builder()
                    .method(method)
                    .uri(path)
                    .header(header::ORIGIN, "http://localhost:5173")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    }
}

#[tokio::test]
async fn calendar_business_errors_preserve_session_but_expiry_removes_it() {
    let state = state();
    let id = Uuid::new_v4().to_string();
    state.sessions.lock().await.insert(
        id.clone(),
        StoredSession {
            client: Arc::new(state.new_client().unwrap()),
            expires_at: Instant::now() + SESSION_TTL,
        },
    );
    let mut headers = HeaderMap::new();
    headers.insert(header::COOKIE, format!("{COOKIE}={id}").parse().unwrap());
    for (code, status) in [
        (
            ErrorCode::ValidationFailed,
            StatusCode::UNPROCESSABLE_ENTITY,
        ),
        (ErrorCode::Conflict, StatusCode::CONFLICT),
        (ErrorCode::PermissionDenied, StatusCode::FORBIDDEN),
    ] {
        let response = session_result::<Issue>(&state, &headers, Err(ApiError::new(code)))
            .await
            .err()
            .unwrap()
            .into_response();
        assert_eq!(response.status(), status);
        assert!(state.session(&headers).await.is_some());
    }
    let _ = session_result::<Issue>(
        &state,
        &headers,
        Err(ApiError::new(ErrorCode::SessionExpired)),
    )
    .await;
    assert!(state.session(&headers).await.is_none());
}
