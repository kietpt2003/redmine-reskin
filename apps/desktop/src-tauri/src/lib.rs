use redmine_client::RedmineSession;
use redmine_core::{ApiError, AuthStatus, ErrorCode, LoginInput, REDMINE_URL};
use redmine_core::{CalendarMonth, CompletionResult, Issue, IssueEditor, IssueSave, IssueUpdate};
use redmine_core::{ExplorerData, ExplorerQuery, ProjectItem, ProjectTaskQuery};
use redmine_core::{FieldOption, ReportOptions, ReportQuery, TimeReport};
use redmine_core::{IssueLookup, TeamEntries, TeamQuery};
use redmine_core::{SubtaskForm, SubtaskInput, SubtaskSave};
use redmine_core::{TaskOptions, TaskPage, TaskQuery};
use redmine_core::{TimeLogForm, TimeLogInput, TimeLogSave};
use std::sync::Arc;
use tauri::State;
use tauri_plugin_opener::OpenerExt;
use tokio::sync::{Mutex, Notify};

#[derive(Default)]
struct NativeAuth(Mutex<Option<Arc<RedmineSession>>>);

/// Wakes a running explorer load when a newer one replaces it.
#[derive(Default)]
struct ExplorerLoads(Notify);

#[tauri::command]
async fn auth_login(
    input: LoginInput,
    auth: State<'_, NativeAuth>,
) -> Result<AuthStatus, ApiError> {
    let mut current = auth.0.lock().await;
    let client = RedmineSession::company()?;
    let profile = client.login(&input).await?;
    *current = Some(Arc::new(client));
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

/// Reports and task lists can be slow: the session lock is released so they do not block other commands.
async fn report_session(auth: &NativeAuth) -> Result<Arc<RedmineSession>, ApiError> {
    auth.0
        .lock()
        .await
        .clone()
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))
}

async fn report_result<T>(
    auth: &NativeAuth,
    client: &Arc<RedmineSession>,
    result: Result<T, ApiError>,
) -> Result<T, ApiError> {
    if result
        .as_ref()
        .is_err_and(|e| e.code == ErrorCode::SessionExpired)
    {
        let mut current = auth.0.lock().await;
        // Keep a session created by a newer login.
        if current.as_ref().is_some_and(|now| Arc::ptr_eq(now, client)) {
            *current = None;
        }
    }
    result
}

#[tauri::command]
async fn report_options(auth: State<'_, NativeAuth>) -> Result<ReportOptions, ApiError> {
    let client = report_session(&auth).await?;
    report_result(&auth, &client, client.report_options().await).await
}

#[tauri::command]
async fn report_filter_options(
    key: String,
    auth: State<'_, NativeAuth>,
) -> Result<Vec<FieldOption>, ApiError> {
    let client = report_session(&auth).await?;
    report_result(&auth, &client, client.report_filter_options(&key).await).await
}

#[tauri::command]
async fn report_time(
    query: ReportQuery,
    auth: State<'_, NativeAuth>,
) -> Result<TimeReport, ApiError> {
    let client = report_session(&auth).await?;
    report_result(&auth, &client, client.time_report(&query).await).await
}

#[tauri::command]
async fn task_options(auth: State<'_, NativeAuth>) -> Result<TaskOptions, ApiError> {
    let client = report_session(&auth).await?;
    report_result(&auth, &client, client.task_options().await).await
}

#[tauri::command]
async fn task_filter_options(
    key: String,
    auth: State<'_, NativeAuth>,
) -> Result<Vec<FieldOption>, ApiError> {
    let client = report_session(&auth).await?;
    report_result(&auth, &client, client.task_filter_options(&key).await).await
}

#[tauri::command]
async fn task_list(query: TaskQuery, auth: State<'_, NativeAuth>) -> Result<TaskPage, ApiError> {
    let client = report_session(&auth).await?;
    report_result(&auth, &client, client.tasks(&query).await).await
}

#[tauri::command]
async fn project_list(auth: State<'_, NativeAuth>) -> Result<Vec<ProjectItem>, ApiError> {
    let client = report_session(&auth).await?;
    report_result(&auth, &client, client.project_list().await).await
}

#[tauri::command]
async fn project_tasks(
    query: ProjectTaskQuery,
    auth: State<'_, NativeAuth>,
) -> Result<TaskPage, ApiError> {
    let client = report_session(&auth).await?;
    report_result(&auth, &client, client.project_tasks(&query).await).await
}

#[tauri::command]
async fn team_options(auth: State<'_, NativeAuth>) -> Result<TaskOptions, ApiError> {
    let client = report_session(&auth).await?;
    report_result(&auth, &client, client.team_options().await).await
}

#[tauri::command]
async fn team_entries(
    query: TeamQuery,
    auth: State<'_, NativeAuth>,
) -> Result<TeamEntries, ApiError> {
    let client = report_session(&auth).await?;
    report_result(&auth, &client, client.team_entries(&query).await).await
}

#[tauri::command]
async fn team_issues(
    query: IssueLookup,
    auth: State<'_, NativeAuth>,
) -> Result<Vec<Issue>, ApiError> {
    let client = report_session(&auth).await?;
    report_result(&auth, &client, client.issues(&query).await).await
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

#[tauri::command]
async fn subtask_form(
    parent_id: u32,
    tracker_id: Option<u32>,
    auth: State<'_, NativeAuth>,
) -> Result<SubtaskForm, ApiError> {
    let mut current = auth.0.lock().await;
    let client = current
        .as_ref()
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    let result = client.subtask_form(parent_id, tracker_id).await;
    if result
        .as_ref()
        .is_err_and(|e| e.code == ErrorCode::SessionExpired)
    {
        *current = None;
    }
    result
}

#[tauri::command]
async fn subtask_create(
    parent_id: u32,
    input: SubtaskInput,
    auth: State<'_, NativeAuth>,
) -> Result<SubtaskSave, ApiError> {
    let mut current = auth.0.lock().await;
    let client = current
        .as_ref()
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    let result = client.create_subtask(parent_id, &input).await;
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
        .manage(ExplorerLoads::default())
        .invoke_handler(tauri::generate_handler![
            auth_login,
            auth_status,
            auth_logout,
            open_redmine,
            report_options,
            report_filter_options,
            report_time,
            task_options,
            task_filter_options,
            task_list,
            team_options,
            team_entries,
            team_issues,
            calendar_month,
            calendar_issue,
            calendar_issue_editor,
            calendar_update_issue,
            calendar_complete_issue,
            calendar_time_log_form,
            calendar_log_time,
            open_issue,
            explorer_load,
            project_list,
            project_tasks,
            open_project,
            open_new_subtask,
            subtask_form,
            subtask_create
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

// The session lock is released while loading: a large tree must not block other commands.
#[tauri::command]
async fn explorer_load(
    query: ExplorerQuery,
    auth: State<'_, NativeAuth>,
    loads: State<'_, ExplorerLoads>,
) -> Result<ExplorerData, ApiError> {
    loads.0.notify_waiters();
    let replaced = loads.0.notified();
    let client = auth
        .0
        .lock()
        .await
        .clone()
        .ok_or_else(|| ApiError::new(ErrorCode::SessionExpired))?;
    let result = tokio::select! {
        result = client.explorer(&query) => result,
        () = replaced => return Err(ApiError::new(ErrorCode::UpstreamUnavailable)),
    };
    if result
        .as_ref()
        .is_err_and(|e| e.code == ErrorCode::SessionExpired)
    {
        let mut current = auth.0.lock().await;
        // Keep a session created by a newer login.
        if current
            .as_ref()
            .is_some_and(|now| Arc::ptr_eq(now, &client))
        {
            *current = None;
        }
    }
    result
}

#[tauri::command]
fn open_project(id: u32, app: tauri::AppHandle) -> Result<(), ApiError> {
    app.opener()
        .open_url(format!("{REDMINE_URL}projects/{id}"), None::<&str>)
        .map_err(|_| ApiError::new(ErrorCode::UnexpectedResponse))
}

#[tauri::command]
fn open_new_subtask(
    project_id: u32,
    parent_id: u32,
    app: tauri::AppHandle,
) -> Result<(), ApiError> {
    app.opener()
        .open_url(
            format!(
                "{REDMINE_URL}projects/{project_id}/issues/new?issue%5Bparent_issue_id%5D={parent_id}"
            ),
            None::<&str>,
        )
        .map_err(|_| ApiError::new(ErrorCode::UnexpectedResponse))
}
