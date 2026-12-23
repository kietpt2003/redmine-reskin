use axum::http::{HeaderValue, header};
use std::{net::SocketAddr, path::PathBuf};
use tower_http::services::{ServeDir, ServeFile};
use tower_http::set_header::SetResponseHeaderLayer;
use web_gateway::{AppState, api_router};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let origin = std::env::var("PUBLIC_ORIGIN").unwrap_or_else(|_| "http://localhost:5173".into());
    let address: SocketAddr = std::env::var("GATEWAY_BIND")
        .unwrap_or_else(|_| "127.0.0.1:8787".into())
        .parse()?;
    let mut state = AppState::new(origin.clone())?;
    if let Some(secret) = std::env::var("GATEWAY_PROXY_SECRET")
        .ok()
        .filter(|value| !value.is_empty())
    {
        state = state.with_proxy_secret(&secret)?;
    }
    let assets = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../apps/web/dist");
    let app = api_router(state).fallback_service(
        ServeDir::new(&assets).not_found_service(ServeFile::new(assets.join("index.html")))
    )
    .layer(SetResponseHeaderLayer::if_not_present(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff")))
    .layer(SetResponseHeaderLayer::if_not_present(header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'")));
    let listener = tokio::net::TcpListener::bind(address).await?;
    println!("Redmine gateway listening on http://{address}; app origin: {origin}");
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(async {
        let _ = tokio::signal::ctrl_c().await;
    })
    .await?;
    Ok(())
}
