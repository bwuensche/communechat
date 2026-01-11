//! Commune Media Service
//!
//! Handles voice, video, and screen sharing via LiveKit integration.

use axum::{routing::get, Router};
use std::net::SocketAddr;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

mod livekit;
mod voice;
mod screen;

#[tokio::main]
async fn main() {
    // Initialize logging
    tracing_subscriber::registry()
        .with(tracing_subscriber::EnvFilter::new(
            std::env::var("RUST_LOG").unwrap_or_else(|_| "info".into()),
        ))
        .with(tracing_subscriber::fmt::layer())
        .init();

    // Load environment variables
    dotenvy::dotenv().ok();

    // Build router
    let app = Router::new()
        .route("/health", get(health_check))
        .route("/api/v1", get(api_info));

    // TODO: Add routes
    // - POST /rooms/:channelId/join
    // - POST /rooms/:channelId/leave
    // - GET /rooms/:channelId/participants
    // - POST /rooms/:channelId/screen-share/start
    // - POST /rooms/:channelId/screen-share/stop

    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(3002);

    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    tracing::info!("Media service starting on {}", addr);

    let listener = tokio::net::TcpListener::bind(addr).await.unwrap();
    axum::serve(listener, app).await.unwrap();
}

async fn health_check() -> &'static str {
    "ok"
}

async fn api_info() -> &'static str {
    "Commune Media Service v0.1.0"
}
