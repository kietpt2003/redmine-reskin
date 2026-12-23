use super::*;
use axum::{
    Form, Router,
    extract::State,
    http::{HeaderMap, StatusCode as HttpStatus, header},
    response::{IntoResponse, Response},
    routing::get,
};
use std::{
    collections::HashMap,
    sync::{
        Arc,
        atomic::{AtomicU8, Ordering},
    },
};

const LOGIN: &str = "<form action='/login'><input name='authenticity_token' value='csrf&amp;token'><input name='username'><input name='password' type='password'></form>";
const ACCOUNT: &str = "<div id='loggedas'>Logged in as <a class='user active' href='/users/42'>demo.user</a></div><form><input name='user[firstname]' value='Demo'><input name='user[lastname]' value='User'></form>";

struct MockServer {
    base: Url,
    mode: Arc<AtomicU8>,
    task: tokio::task::JoinHandle<()>,
}

impl Drop for MockServer {
    fn drop(&mut self) {
        self.task.abort();
    }
}

async fn server(mode: u8) -> MockServer {
    async fn login_page() -> Response {
        let mut response = LOGIN.into_response();
        response.headers_mut().append(
            header::SET_COOKIE,
            "preflight=yes; Path=/; HttpOnly".parse().unwrap(),
        );
        response.headers_mut().append(
            header::SET_COOKIE,
            "secondary=retained; Path=/".parse().unwrap(),
        );
        response
    }
    async fn login_post(
        State(mode): State<Arc<AtomicU8>>,
        headers: HeaderMap,
        Form(form): Form<HashMap<String, String>>,
    ) -> Response {
        let cookies = headers.get(header::COOKIE).unwrap().to_str().unwrap();
        assert!(cookies.contains("preflight=yes"));
        assert!(cookies.contains("secondary=retained"));
        assert_eq!(form.get("authenticity_token").unwrap(), "csrf&token");
        assert_eq!(form.get("username").unwrap(), "demo.user");
        assert_eq!(form.get("password").unwrap(), " demo&= mật khẩu ");
        match mode.load(Ordering::SeqCst) {
            1 => (HttpStatus::OK, LOGIN).into_response(),
            2 => (HttpStatus::FOUND, [(header::LOCATION, "/login")]).into_response(),
            3 => (
                HttpStatus::FOUND,
                [(header::LOCATION, "https://other.invalid/collect")],
            )
                .into_response(),
            4 => (HttpStatus::FOUND, [(header::LOCATION, "/account/twofa")]).into_response(),
            7 => (HttpStatus::OK, "<input name='twofa_code'>").into_response(),
            8 => (HttpStatus::TOO_MANY_REQUESTS, "Rate limited").into_response(),
            9 => (HttpStatus::UNAUTHORIZED, "Unauthorized").into_response(),
            _ => (
                HttpStatus::FOUND,
                [
                    (header::LOCATION, "/my/page"),
                    (header::SET_COOKIE, "logged=yes; Path=/; HttpOnly"),
                ],
            )
                .into_response(),
        }
    }
    async fn account(State(mode): State<Arc<AtomicU8>>, headers: HeaderMap) -> Response {
        match mode.load(Ordering::SeqCst) {
            5 => return (HttpStatus::FORBIDDEN, "Forbidden").into_response(),
            6 => return (HttpStatus::FOUND, [(header::LOCATION, "/login")]).into_response(),
            _ => {}
        }
        let cookies = headers
            .get(header::COOKIE)
            .and_then(|value| value.to_str().ok())
            .unwrap_or_default();
        if cookies.contains("logged=yes") {
            (HttpStatus::OK, ACCOUNT).into_response()
        } else {
            (HttpStatus::FOUND, [(header::LOCATION, "/login")]).into_response()
        }
    }
    let mode = Arc::new(AtomicU8::new(mode));
    let app = Router::new()
        .route("/login", get(login_page).post(login_post))
        .route("/my/account", get(account))
        .with_state(mode.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = Url::parse(&format!("http://{}/", listener.local_addr().unwrap())).unwrap();
    let task = tokio::spawn(async {
        axum::serve(listener, app).await.unwrap();
    });
    MockServer { base, mode, task }
}

fn credentials() -> LoginInput {
    LoginInput {
        username: "  demo.user  ".into(),
        password: " demo&= mật khẩu ".into(),
    }
}

#[tokio::test]
async fn csrf_cookie_rotation_identity_and_expiry() {
    let mock = server(0).await;
    let session = RedmineSession::new(mock.base.clone()).unwrap();
    let profile = session.login(&credentials()).await.unwrap();
    assert_eq!(
        profile,
        Profile {
            id: 42,
            login: "demo.user".into(),
            display_name: "Demo User".into()
        }
    );
    assert_eq!(session.profile().await.unwrap(), profile);
    mock.mode.store(5, Ordering::SeqCst);
    assert_eq!(
        session.profile().await.unwrap_err().code,
        ErrorCode::PermissionDenied
    );
    mock.mode.store(0, Ordering::SeqCst);
    assert!(
        session.profile().await.is_ok(),
        "A 403 must not erase the session"
    );
    mock.mode.store(6, Ordering::SeqCst);
    assert_eq!(
        session.profile().await.unwrap_err().code,
        ErrorCode::SessionExpired
    );
}

#[tokio::test]
async fn errors_do_not_treat_redirect_as_success() {
    for (mode, expected) in [
        (1, ErrorCode::InvalidCredentials),
        (2, ErrorCode::InvalidCredentials),
        (3, ErrorCode::UnexpectedResponse),
        (4, ErrorCode::TwoFactorRequired),
        (7, ErrorCode::TwoFactorRequired),
        (8, ErrorCode::RateLimited),
        (9, ErrorCode::InvalidCredentials),
    ] {
        let mock = server(mode).await;
        let session = RedmineSession::new(mock.base.clone()).unwrap();
        assert_eq!(
            session.login(&credentials()).await.unwrap_err().code,
            expected,
            "mode {mode}"
        );
    }
}

#[tokio::test]
async fn sessions_do_not_share_cookies() {
    let mock = server(0).await;
    let first = RedmineSession::new(mock.base.clone()).unwrap();
    let second = RedmineSession::new(mock.base.clone()).unwrap();
    first.login(&credentials()).await.unwrap();
    assert_eq!(
        second.profile().await.unwrap_err().code,
        ErrorCode::SessionExpired
    );
    assert!(first.profile().await.is_ok());
}

#[test]
fn unknown_html_is_not_a_profile() {
    assert_eq!(
        parse_profile("<h1>Maintenance</h1>").unwrap_err().code,
        ErrorCode::UnexpectedResponse
    );
    assert_eq!(
        login_token("<form></form>").unwrap_err().code,
        ErrorCode::UnexpectedResponse
    );
}
