//! Commune Media Service
//!
//! Handles voice, video, and screen sharing via LiveKit integration.

use axum::{
    routing::{get, post},
    Router,
};
use std::net::SocketAddr;
use std::sync::Arc;
use tower_http::cors::{Any, CorsLayer};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

mod livekit;
mod screen;
mod stream;
mod voice;

use livekit::{LiveKitConfig, TokenGenerator};

/// Application state shared across handlers
pub struct AppState {
    pub redis: redis::Client,
    pub token_generator: TokenGenerator,
}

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

    // Initialize LiveKit config
    let livekit_config = LiveKitConfig::from_env().expect("Failed to load LiveKit config");
    tracing::info!("LiveKit URL: {}", livekit_config.url);

    // Initialize Redis
    let redis_url = std::env::var("REDIS_URL").unwrap_or_else(|_| "redis://localhost:6379".into());
    let redis = redis::Client::open(redis_url).expect("Failed to connect to Redis");
    tracing::info!("Connected to Redis");

    // Create application state
    let state = Arc::new(AppState {
        redis,
        token_generator: TokenGenerator::new(livekit_config),
    });

    // CORS configuration
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    // Build router
    let app = Router::new()
        // Health and info
        .route("/health", get(health_check))
        .route("/api/v1", get(api_info))
        // Voice routes
        .route("/rooms/:channel_id/join", post(voice::join_handler))
        .route("/rooms/:channel_id/leave", post(voice::leave_handler))
        .route(
            "/rooms/:channel_id/participants",
            get(voice::participants_handler),
        )
        // Screen share routes (F007)
        .route(
            "/rooms/:channel_id/screen/start",
            post(screen::start_handler),
        )
        .route(
            "/rooms/:channel_id/screen/stop",
            post(screen::stop_handler),
        )
        .route(
            "/rooms/:channel_id/screen/status",
            get(screen::status_handler),
        )
        // Live streaming routes (F014)
        .route(
            "/rooms/:channel_id/stream/start",
            post(stream::start_handler),
        )
        .route(
            "/rooms/:channel_id/stream/end",
            post(stream::end_handler),
        )
        .route("/rooms/:channel_id/stream", get(stream::get_handler))
        .route(
            "/rooms/:channel_id/stream/viewers",
            get(stream::viewers_handler),
        )
        .route(
            "/rooms/:channel_id/stream/join",
            post(stream::join_handler),
        )
        .route(
            "/rooms/:channel_id/stream/leave",
            post(stream::leave_handler),
        )
        .route(
            "/rooms/:channel_id/stream/chat",
            post(stream::chat_handler).get(stream::chat_history_handler),
        )
        // Apply state and middleware
        .with_state(state)
        .layer(cors);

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
