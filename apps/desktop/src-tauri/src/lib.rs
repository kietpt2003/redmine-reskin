use redmine_client::RedmineSession;
use redmine_core::{ApiError, AuthStatus, ErrorCode, LoginInput, REDMINE_URL};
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

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(NativeAuth::default())
        .invoke_handler(tauri::generate_handler![
            auth_login,
            auth_status,
            auth_logout,
            open_redmine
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
