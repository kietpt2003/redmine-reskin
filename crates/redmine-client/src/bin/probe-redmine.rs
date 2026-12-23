#[tokio::main]
async fn main() {
    match redmine_client::RedmineSession::company()
        .unwrap()
        .probe_login_form()
        .await
    {
        Ok(()) => println!(
            "PASS: company Redmine login form reachable; CSRF field present. No login attempted."
        ),
        Err(error) => {
            eprintln!("Preflight failed: {error}");
            std::process::exit(1);
        }
    }
}
