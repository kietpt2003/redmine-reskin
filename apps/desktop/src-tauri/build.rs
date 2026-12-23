fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "auth_login",
            "auth_status",
            "auth_logout",
            "open_redmine",
        ]),
    ))
    .expect("Tauri build configuration failed");
}
