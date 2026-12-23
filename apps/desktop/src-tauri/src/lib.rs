use redmine_client::RedmineSession;
use redmine_core::{ApiError, AuthStatus, ErrorCode, LoginInput, REDMINE_URL};
use redmine_core::{CalendarMonth, CompletionResult, Issue, IssueEditor, IssueSave, IssueUpdate};
use redmine_core::{TimeLogForm, TimeLogInput, TimeLogSave};
use tauri::State;
use tauri_plugin_opener::OpenerExt;
use tokio::sync::Mutex;

#[derive(Default)]
struct NativeAuth(Mutex<Option<RedmineSession>>);

#[tauri::command]
async fn auth_login(
    input: LoginInput,
    auth: State<'_, NativeAuth>,
) -> Result<AuthStatus, ApiError> {
    let mut current = auth.0.lock().await;
    let client = RedmineSession::company()?;
    let profile = client.login(&input).await?;
    *current = Some(client);
    Ok(AuthStatus {
        profile: Some(profile),
        redmine_url: REDMINE_URL.into(),
    })
}

#[tauri::command]
async fn auth_status(auth: State<'_, NativeAuth>) -> Result<AuthStatus, ApiError> {
    let mut current = auth.0.lock().await;
    let profile = match current.as_ref() {
        Some(client) => match client.profile().await {
            Ok(profile) => Some(profile),
            Err(error) => {
                if error.code == ErrorCode::SessionExpired {
                    *current = None;
                }
                return Err(error);
            }
        },
        None => None,
    };
    Ok(AuthStatus {
        profile,
        redmine_url: REDMINE_URL.into(),
    })
}

#[tauri::command]
async fn auth_logout(auth: State<'_, NativeAuth>) -> Result<AuthStatus, ApiError> {
    *auth.0.lock().await = None;
    Ok(AuthStatus {
        profile: None,
        redmine_url: REDMINE_URL.into(),
    })
}

#[tauri::command]
async fn calendar_month(
    month: String,
    auth: State<'_, NativeAuth>,
) -> Result<CalendarMonth, ApiError> {
    let mut current = auth.0.lock().await;
    let client = current
        .as_ref()
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    let result = client.calendar_month(&month).await;
    if result
        .as_ref()
        .is_err_and(|e| e.code == ErrorCode::SessionExpired)
    {
        *current = None;
    }
    result
}

#[tauri::command]
async fn calendar_issue(id: u32, auth: State<'_, NativeAuth>) -> Result<Issue, ApiError> {
    let mut current = auth.0.lock().await;
    let client = current
        .as_ref()
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    let result = client.issue(id).await;
    if result
        .as_ref()
        .is_err_and(|e| e.code == ErrorCode::SessionExpired)
    {
        *current = None;
    }
    result
}

#[tauri::command]
async fn calendar_issue_editor(
    id: u32,
    auth: State<'_, NativeAuth>,
) -> Result<IssueEditor, ApiError> {
    let mut current = auth.0.lock().await;
    let client = current
        .as_ref()
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    let result = client.issue_editor(id).await;
    if result
        .as_ref()
        .is_err_and(|e| e.code == ErrorCode::SessionExpired)
    {
        *current = None;
    }
    result
}

#[tauri::command]
async fn calendar_update_issue(
    id: u32,
    input: IssueUpdate,
    auth: State<'_, NativeAuth>,
) -> Result<IssueSave, ApiError> {
    let mut current = auth.0.lock().await;
    let client = current
        .as_ref()
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    let result = client.update_issue(id, &input).await;
    if result
        .as_ref()
        .is_err_and(|e| e.code == ErrorCode::SessionExpired)
    {
        *current = None;
    }
    result
}

#[tauri::command]
async fn calendar_complete_issue(
    id: u32,
    auth: State<'_, NativeAuth>,
) -> Result<CompletionResult, ApiError> {
    let mut current = auth.0.lock().await;
    let client = current
        .as_ref()
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    let result = client.complete_issue(id).await;
    if result
        .as_ref()
        .is_err_and(|e| e.code == ErrorCode::SessionExpired)
    {
        *current = None;
    }
    result
}

#[tauri::command]
async fn calendar_time_log_form(
    id: u32,
    auth: State<'_, NativeAuth>,
) -> Result<TimeLogForm, ApiError> {
    let mut current = auth.0.lock().await;
    let client = current
        .as_ref()
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    let result = client.time_log_form(id).await;
    if result
        .as_ref()
        .is_err_and(|e| e.code == ErrorCode::SessionExpired)
    {
        *current = None;
    }
    result
}

#[tauri::command]
async fn calendar_log_time(
    id: u32,
    input: TimeLogInput,
    auth: State<'_, NativeAuth>,
) -> Result<TimeLogSave, ApiError> {
    let mut current = auth.0.lock().await;
    let client = current
        .as_ref()
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    let result = client.log_time(id, &input).await;
    if result
        .as_ref()
        .is_err_and(|e| e.code == ErrorCode::SessionExpired)
    {
        *current = None;
    }
    result
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(NativeAuth::default())
        .invoke_handler(tauri::generate_handler![
            auth_login,
            auth_status,
            auth_logout,
            open_redmine,
            calendar_month,
            calendar_issue,
            calendar_issue_editor,
            calendar_update_issue,
            calendar_complete_issue,
            calendar_time_log_form,
            calendar_log_time,
            open_issue
        ])
        .run(tauri::generate_context!())
        .expect("Unable to start Estuary Redmine");
}

#[tauri::command]
fn open_redmine(app: tauri::AppHandle) -> Result<(), ApiError> {
    app.opener()
        .open_url(REDMINE_URL, None::<&str>)
        .map_err(|_| ApiError::new(ErrorCode::UnexpectedResponse))
}

// Takes an ID, not a URL, so the UI can only open pages on the company Redmine.
#[tauri::command]
fn open_issue(id: u32, app: tauri::AppHandle) -> Result<(), ApiError> {
    app.opener()
        .open_url(format!("{REDMINE_URL}issues/{id}"), None::<&str>)
        .map_err(|_| ApiError::new(ErrorCode::UnexpectedResponse))
}
