mod calendar;
pub use calendar::*;
mod reports;
pub use reports::*;
mod projects;
pub use projects::*;
mod subtasks;
mod tasks;
mod team;
use serde::{Deserialize, Serialize};
pub use subtasks::*;
pub use tasks::*;
pub use team::*;
use ts_rs::TS;
use zeroize::{Zeroize, ZeroizeOnDrop};

pub const REDMINE_URL: &str = "https://redmine.estuary.solutions/";

// Deliberately no Debug or Serialize: credentials never enter responses/logs.
#[derive(Deserialize, Zeroize, ZeroizeOnDrop, TS)]
#[serde(deny_unknown_fields)]
#[ts(export_to = "LoginInput.ts")]
pub struct LoginInput {
    pub username: String,
    pub password: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq, TS)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub id: u32,
    pub login: String,
    pub display_name: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq, TS)]
#[serde(rename_all = "camelCase")]
pub struct AuthStatus {
    pub profile: Option<Profile>,
    pub redmine_url: String,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq, TS)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ErrorCode {
    InvalidInput,
    InvalidCredentials,
    SessionExpired,
    PermissionDenied,
    TwoFactorRequired,
    UpstreamUnavailable,
    UnexpectedResponse,
    RateLimited,
    InvalidOrigin,
    ValidationFailed,
    Conflict,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq, TS)]
pub struct ApiError {
    pub code: ErrorCode,
    pub message: String,
}

impl ApiError {
    pub fn new(code: ErrorCode) -> Self {
        let message = match code {
            ErrorCode::ValidationFailed => {
                "Không lưu được issue. Kiểm tra các trường bắt buộc và workflow."
            }
            ErrorCode::Conflict => {
                "Issue đã được người khác thay đổi. Mở lại để tải dữ liệu mới nhất."
            }
            ErrorCode::InvalidInput => "Vui lòng nhập tên đăng nhập và mật khẩu hợp lệ.",
            ErrorCode::InvalidCredentials => "Tên đăng nhập hoặc mật khẩu Redmine không đúng.",
            ErrorCode::SessionExpired => "Phiên Redmine đã hết hạn. Vui lòng đăng nhập lại.",
            ErrorCode::PermissionDenied => "Tài khoản không có quyền truy cập nội dung này.",
            ErrorCode::TwoFactorRequired => {
                "Tài khoản yêu cầu xác thực hai bước. Bản cơ bản chưa hỗ trợ bước này; vui lòng dùng Redmine gốc."
            }
            ErrorCode::UpstreamUnavailable => {
                "Chưa kết nối được Redmine. Vui lòng kiểm tra mạng và thử lại."
            }
            ErrorCode::UnexpectedResponse => {
                "Phản hồi Redmine chưa được hỗ trợ. Vui lòng thử lại hoặc mở Redmine gốc."
            }
            ErrorCode::RateLimited => {
                "Có quá nhiều yêu cầu đăng nhập. Vui lòng chờ một phút rồi thử lại."
            }
            ErrorCode::InvalidOrigin => {
                "Nguồn truy cập không hợp lệ. Vui lòng mở lại ứng dụng từ địa chỉ đã cấu hình."
            }
        };
        Self {
            code,
            message: message.to_owned(),
        }
    }
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.message)
    }
}

impl std::error::Error for ApiError {}

pub fn validate_login(input: &LoginInput) -> Result<(), ApiError> {
    if input.username.trim().is_empty()
        || input.username.len() > 256
        || input.password.is_empty()
        || input.password.len() > 4096
    {
        return Err(ApiError::new(ErrorCode::InvalidInput));
    }
    Ok(())
}
