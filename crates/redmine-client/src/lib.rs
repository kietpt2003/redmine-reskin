use redmine_core::{ApiError, ErrorCode, LoginInput, Profile, REDMINE_URL, validate_login};
use reqwest::{Client, Response, StatusCode, redirect::Policy};
use scraper::{Html, Selector};
use std::time::Duration;
use url::Url;
use zeroize::Zeroizing;

mod calendar;
mod projects;
mod reports;
mod subtasks;
mod tasks;
mod team;

const MAX_BODY: usize = 2 * 1024 * 1024;
// A page of 100 issues carries every full description.
const MAX_JSON: usize = 16 * 1024 * 1024;

// Each authenticated account owns a separate reqwest cookie jar. Never log this object.
pub struct RedmineSession {
    client: Client,
    base: Url,
    // Redmine ignores session cookies on .json routes. RAM only; never sent to the UI.
    api_key: tokio::sync::Mutex<Option<Zeroizing<String>>>,
}

impl RedmineSession {
    /// Local fixture server only; enabled by the gateway's test dependency.
    #[cfg(feature = "test-support")]
    pub fn test_server(base: Url) -> Result<Self, ApiError> {
        if base.scheme() != "http" || base.host_str() != Some("127.0.0.1") {
            return Err(ApiError::new(ErrorCode::InvalidInput));
        }
        Self::new(base)
    }

    pub fn company() -> Result<Self, ApiError> {
        Self::new(Url::parse(REDMINE_URL).unwrap())
    }

    fn new(base: Url) -> Result<Self, ApiError> {
        let client = Client::builder()
            .cookie_store(true)
            .redirect(Policy::none())
            .timeout(Duration::from_secs(25))
            .connect_timeout(Duration::from_secs(10))
            .user_agent("Estuary-Redmine-Reskin/0.1.0")
            .build()
            .map_err(|_| ApiError::new(ErrorCode::UpstreamUnavailable))?;
        Ok(Self {
            client,
            base,
            api_key: Default::default(),
        })
    }

    fn endpoint(&self, path: &str) -> Url {
        self.base.join(path).unwrap()
    }

    async fn get(&self, target: Url) -> Result<Response, ApiError> {
        self.get_with_key(target, None).await
    }

    // Redirects stay on the Redmine origin, so the key can never reach another host.
    async fn get_with_key(&self, mut target: Url, key: Option<&str>) -> Result<Response, ApiError> {
        for _ in 0..6 {
            let mut request = self.client.get(target.clone());
            if let Some(key) = key {
                let mut value = reqwest::header::HeaderValue::from_str(key)
                    .map_err(|_| ApiError::new(ErrorCode::UnexpectedResponse))?;
                value.set_sensitive(true);
                request = request.header("X-Redmine-API-Key", value);
            }
            let response = request.send().await.map_err(network_error)?;
            if response.status().is_redirection() {
                target = self.redirect_target(&target, &response)?;
                continue;
            }
            return Ok(response);
        }
        Err(ApiError::new(ErrorCode::UnexpectedResponse))
    }

    fn redirect_target(&self, source: &Url, response: &Response) -> Result<Url, ApiError> {
        let location = response
            .headers()
            .get(reqwest::header::LOCATION)
            .and_then(|value| value.to_str().ok())
            .ok_or_else(|| ApiError::new(ErrorCode::UnexpectedResponse))?;
        let target = source
            .join(location)
            .map_err(|_| ApiError::new(ErrorCode::UnexpectedResponse))?;
        if target.origin() != self.base.origin()
            || !target.username().is_empty()
            || target.password().is_some()
        {
            return Err(ApiError::new(ErrorCode::UnexpectedResponse));
        }
        Ok(target)
    }

    /// GET login + CSRF, POST credentials, then verify the current account using
    /// authenticated HTML. REST API access is not required for basic login.
    pub async fn login(&self, input: &LoginInput) -> Result<Profile, ApiError> {
        validate_login(input)?;
        let response = self.get(self.endpoint("login")).await?;
        check_status(response.status())?;
        let token = Zeroizing::new(login_token(&read_body(response).await?)?);
        let response = self
            .client
            .post(self.endpoint("login"))
            .header(reqwest::header::REFERER, self.endpoint("login").as_str())
            .header(
                reqwest::header::ORIGIN,
                self.base.origin().ascii_serialization(),
            )
            .form(&[
                ("utf8", "✓"),
                ("authenticity_token", token.as_str()),
                ("username", input.username.trim()),
                ("password", input.password.as_str()),
                ("login", "Login"),
            ])
            .send()
            .await
            .map_err(network_error)?;
        let status = response.status();
        if status.is_redirection() {
            let target = self.redirect_target(response.url(), &response)?;
            if is_two_factor_path(target.path()) {
                return Err(ApiError::new(ErrorCode::TwoFactorRequired));
            }
        } else {
            if status == StatusCode::UNAUTHORIZED {
                return Err(ApiError::new(ErrorCode::InvalidCredentials));
            }
            check_status(status)?;
            let html = read_body(response).await?;
            if requires_two_factor(&html) {
                return Err(ApiError::new(ErrorCode::TwoFactorRequired));
            }
            if has_login_form(&html)
                || Html::parse_document(&html)
                    .select(&selector("#flash_error"))
                    .next()
                    .is_some()
            {
                return Err(ApiError::new(ErrorCode::InvalidCredentials));
            }
        }
        // A 302 alone is not proof of authentication (it could be a failed login/SSO).
        self.profile().await.map_err(|error| {
            if error.code == ErrorCode::SessionExpired {
                ApiError::new(ErrorCode::InvalidCredentials)
            } else {
                error
            }
        })
    }

    pub async fn profile(&self) -> Result<Profile, ApiError> {
        let response = self.get(self.endpoint("my/account")).await?;
        if response.url().path().trim_end_matches('/') == "/login" {
            return Err(ApiError::new(ErrorCode::SessionExpired));
        }
        if is_two_factor_path(response.url().path()) {
            return Err(ApiError::new(ErrorCode::TwoFactorRequired));
        }
        check_status(response.status())?;
        parse_profile(&read_body(response).await?)
    }

    /// Live preflight reads only the public login form, never prints its token.
    pub async fn probe_login_form(&self) -> Result<(), ApiError> {
        let response = self.get(self.endpoint("login")).await?;
        check_status(response.status())?;
        let _token = Zeroizing::new(login_token(&read_body(response).await?)?);
        Ok(())
    }
}

fn selector(css: &str) -> Selector {
    Selector::parse(css).expect("Static selector")
}

fn has_login_form(html: &str) -> bool {
    Html::parse_document(html)
        .select(&selector("input[name='password']"))
        .next()
        .is_some()
}

fn is_two_factor_path(path: &str) -> bool {
    path.contains("twofa") || path.contains("two_factor") || path.contains("otp")
}

fn requires_two_factor(html: &str) -> bool {
    Html::parse_document(html)
        .select(&selector(
            "input[name='twofa_code'], input[name='otp'], input[autocomplete='one-time-code']",
        ))
        .next()
        .is_some()
}

fn login_token(html: &str) -> Result<String, ApiError> {
    let document = Html::parse_document(html);
    document
        .select(&selector("form input[name='authenticity_token']"))
        .filter_map(|node| node.value().attr("value"))
        .find(|token| !token.is_empty())
        .map(str::to_owned)
        .ok_or_else(|| ApiError::new(ErrorCode::UnexpectedResponse))
}

fn parse_profile(html: &str) -> Result<Profile, ApiError> {
    if requires_two_factor(html) {
        return Err(ApiError::new(ErrorCode::TwoFactorRequired));
    }
    if has_login_form(html) {
        return Err(ApiError::new(ErrorCode::SessionExpired));
    }
    let document = Html::parse_document(html);
    let account = document
        .select(&selector("#loggedas a[href]"))
        .next()
        .ok_or_else(|| ApiError::new(ErrorCode::UnexpectedResponse))?;
    let id = account
        .value()
        .attr("href")
        .and_then(|path| path.split('?').next())
        .and_then(|path| path.trim_end_matches('/').rsplit('/').next())
        .and_then(|id| id.parse::<u32>().ok())
        .filter(|id| *id > 0)
        .ok_or_else(|| ApiError::new(ErrorCode::UnexpectedResponse))?;
    let login = account.text().collect::<String>().trim().to_owned();
    if login.is_empty() {
        return Err(ApiError::new(ErrorCode::UnexpectedResponse));
    }
    let input_value = |name: &str| {
        document
            .select(&selector(&format!("input[name='user[{name}]']")))
            .next()
            .and_then(|node| node.value().attr("value"))
            .unwrap_or_default()
            .trim()
            .to_owned()
    };
    let display_name = format!("{} {}", input_value("firstname"), input_value("lastname"))
        .trim()
        .to_owned();
    Ok(Profile {
        id,
        display_name: if display_name.is_empty() {
            login.clone()
        } else {
            display_name
        },
        login,
    })
}

fn check_status(status: StatusCode) -> Result<(), ApiError> {
    if status.is_success() {
        return Ok(());
    }
    Err(ApiError::new(match status {
        StatusCode::UNAUTHORIZED => ErrorCode::SessionExpired,
        StatusCode::FORBIDDEN => ErrorCode::PermissionDenied,
        StatusCode::TOO_MANY_REQUESTS => ErrorCode::RateLimited,
        status if status.is_server_error() => ErrorCode::UpstreamUnavailable,
        _ => ErrorCode::UnexpectedResponse,
    }))
}

fn network_error(_: reqwest::Error) -> ApiError {
    ApiError::new(ErrorCode::UpstreamUnavailable)
}

async fn read_body(response: Response) -> Result<String, ApiError> {
    read_limited(response, MAX_BODY).await
}

async fn read_limited(mut response: Response, max: usize) -> Result<String, ApiError> {
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(network_error)? {
        if body.len() + chunk.len() > max {
            return Err(ApiError::new(ErrorCode::UnexpectedResponse));
        }
        body.extend_from_slice(&chunk);
    }
    String::from_utf8(body).map_err(|_| ApiError::new(ErrorCode::UnexpectedResponse))
}

#[cfg(test)]
mod tests;
