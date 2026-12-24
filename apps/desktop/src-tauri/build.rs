fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "auth_login",
            "auth_status",
            "auth_logout",
            "open_redmine",
            "report_options",
            "report_filter_options",
            "report_time",
            "calendar_month",
            "calendar_issue",
            "calendar_issue_editor",
            "calendar_update_issue",
            "calendar_complete_issue",
            "calendar_time_log_form",
            "calendar_log_time",
            "open_issue",
            "explorer_load",
            "open_project",
            "open_new_subtask",
            "subtask_form",
            "subtask_create",
        ]),
    ))
    .expect("Tauri build configuration failed");
}
