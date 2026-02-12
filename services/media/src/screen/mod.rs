//! Screen sharing module (F007)
//!
//! Manages screen share state in Redis with single-screener enforcement.

use axum::{
    extract::{Path, State},
    http::StatusCode,
    response::IntoResponse,
    Json,
};
use redis::AsyncCommands;
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use thiserror::Error;

use crate::voice::{participants_key, PARTICIPANT_HASH_TTL_SECONDS};
use crate::AppState;

#[derive(Debug, Error)]
pub enum ScreenShareError {
    #[error("Redis error: {0}")]
    Redis(#[from] redis::RedisError),
    #[error("Serialization error: {0}")]
    Serialization(#[from] serde_json::Error),
    #[error("Another user is already sharing in this channel")]
    AlreadySharing,
    #[error("User is not in this voice channel")]
    NotInChannel,
    #[error("User is not sharing")]
    NotSharing,
}

/// Screen share quality options
#[derive(Debug, Clone, Serialize, Deserialize)]
#[allow(dead_code)]
pub enum ScreenShareQuality {
    #[serde(rename = "720p30")]
    Hd720p30,
    #[serde(rename = "1080p30")]
    Hd1080p30,
    #[serde(rename = "1080p60")]
    Hd1080p60,
    #[serde(rename = "1440p30")]
    Qhd1440p30,
    #[serde(rename = "1440p60")]
    Qhd1440p60,
}

impl Default for ScreenShareQuality {
    fn default() -> Self {
        Self::Hd1080p30
    }
}

/// Request to start screen share
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartScreenShareRequest {
    pub user_id: String,
}

/// Request to stop screen share
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StopScreenShareRequest {
    pub user_id: String,
}

/// Response for screen share operations
#[derive(Debug, Serialize)]
pub struct ScreenShareResponse {
    pub success: bool,
}

/// Response with current screen sharer info
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenShareStatusResponse {
    pub active: bool,
    pub user_id: Option<String>,
}

/// Redis key for active screen sharer in a channel
fn screenshare_key(channel_id: &str) -> String {
    format!("voice:{}:screenshare", channel_id)
}

/// Check if anyone is currently screen sharing in a channel
pub async fn get_active_screener(
    state: &AppState,
    channel_id: &str,
) -> Result<Option<String>, ScreenShareError> {
    let mut conn = state.redis.get_multiplexed_async_connection().await?;
    let user_id: Option<String> = conn.get(screenshare_key(channel_id)).await?;
    Ok(user_id)
}

/// Start screen sharing (enforces single-screener rule)
pub async fn start_screen_share(
    state: &AppState,
    channel_id: &str,
    user_id: &str,
) -> Result<(), ScreenShareError> {
    let mut conn = state.redis.get_multiplexed_async_connection().await?;
    let key = screenshare_key(channel_id);

    // Check if user is in channel
    let participant_key = participants_key(channel_id);
    let is_in_channel: bool = conn.hexists(&participant_key, user_id).await?;
    if !is_in_channel {
        return Err(ScreenShareError::NotInChannel);
    }

    // Try to set screen sharer atomically with SETNX
    let was_set: bool = conn.set_nx(&key, user_id).await?;
    if !was_set {
        // Check if the existing screener is the same user (allow re-start)
        let existing: Option<String> = conn.get(&key).await?;
        if existing.as_deref() != Some(user_id) {
            return Err(ScreenShareError::AlreadySharing);
        }
    }

    // Update participant's streaming state
    let participant_json: Option<String> = conn.hget(&participant_key, user_id).await?;
    if let Some(json) = participant_json {
        let mut participant: serde_json::Value = serde_json::from_str(&json)?;
        participant["streaming"] = serde_json::Value::Bool(true);
        conn.hset::<_, _, _, ()>(&participant_key, user_id, participant.to_string())
            .await?;
        conn.expire::<_, ()>(&participant_key, PARTICIPANT_HASH_TTL_SECONDS).await?;
    }

    tracing::info!(
        channel_id = %channel_id,
        user_id = %user_id,
        "Screen share started"
    );

    Ok(())
}

/// Stop screen sharing
pub async fn stop_screen_share(
    state: &AppState,
    channel_id: &str,
    user_id: &str,
) -> Result<(), ScreenShareError> {
    let mut conn = state.redis.get_multiplexed_async_connection().await?;
    let key = screenshare_key(channel_id);

    // Verify user is the current screener
    let current: Option<String> = conn.get(&key).await?;
    if current.as_deref() != Some(user_id) {
        return Err(ScreenShareError::NotSharing);
    }

    // Remove screen sharer
    conn.del::<_, ()>(&key).await?;

    // Update participant's streaming state
    let participant_key = participants_key(channel_id);
    let participant_json: Option<String> = conn.hget(&participant_key, user_id).await?;
    if let Some(json) = participant_json {
        let mut participant: serde_json::Value = serde_json::from_str(&json)?;
        participant["streaming"] = serde_json::Value::Bool(false);
        conn.hset::<_, _, _, ()>(&participant_key, user_id, participant.to_string())
            .await?;
        conn.expire::<_, ()>(&participant_key, PARTICIPANT_HASH_TTL_SECONDS).await?;
    }

    tracing::info!(
        channel_id = %channel_id,
        user_id = %user_id,
        "Screen share stopped"
    );

    Ok(())
}

/// Force stop screen share for a user (called on disconnect)
pub async fn force_stop_screen_share(
    state: &AppState,
    channel_id: &str,
    user_id: &str,
) -> Result<(), ScreenShareError> {
    let mut conn = state.redis.get_multiplexed_async_connection().await?;
    let key = screenshare_key(channel_id);

    // Only delete if this user is the screener
    let current: Option<String> = conn.get(&key).await?;
    if current.as_deref() == Some(user_id) {
        conn.del::<_, ()>(&key).await?;
        tracing::info!(
            channel_id = %channel_id,
            user_id = %user_id,
            "Screen share force stopped on disconnect"
        );
    }

    Ok(())
}

// HTTP Handlers

/// POST /rooms/:channel_id/screen/start
pub async fn start_handler(
    State(state): State<Arc<AppState>>,
    Path(channel_id): Path<String>,
    Json(req): Json<StartScreenShareRequest>,
) -> Result<Json<ScreenShareResponse>, ScreenShareAppError> {
    start_screen_share(&state, &channel_id, &req.user_id).await?;
    Ok(Json(ScreenShareResponse { success: true }))
}

/// POST /rooms/:channel_id/screen/stop
pub async fn stop_handler(
    State(state): State<Arc<AppState>>,
    Path(channel_id): Path<String>,
    Json(req): Json<StopScreenShareRequest>,
) -> Result<Json<ScreenShareResponse>, ScreenShareAppError> {
    stop_screen_share(&state, &channel_id, &req.user_id).await?;
    Ok(Json(ScreenShareResponse { success: true }))
}

/// GET /rooms/:channel_id/screen/status
pub async fn status_handler(
    State(state): State<Arc<AppState>>,
    Path(channel_id): Path<String>,
) -> Result<Json<ScreenShareStatusResponse>, ScreenShareAppError> {
    let user_id = get_active_screener(&state, &channel_id).await?;
    Ok(Json(ScreenShareStatusResponse {
        active: user_id.is_some(),
        user_id,
    }))
}

// Error handling

pub struct ScreenShareAppError(ScreenShareError);

impl IntoResponse for ScreenShareAppError {
    fn into_response(self) -> axum::response::Response {
        let (status, message) = match &self.0 {
            ScreenShareError::AlreadySharing => {
                (StatusCode::CONFLICT, "Another user is already sharing")
            }
            ScreenShareError::NotInChannel => {
                (StatusCode::BAD_REQUEST, "User is not in this voice channel")
            }
            ScreenShareError::NotSharing => (StatusCode::NOT_FOUND, "User is not sharing"),
            ScreenShareError::Redis(e) => {
                tracing::error!("Redis error: {:?}", e);
                (StatusCode::INTERNAL_SERVER_ERROR, "Internal server error")
            }
            ScreenShareError::Serialization(e) => {
                tracing::error!("Serialization error: {:?}", e);
                (StatusCode::INTERNAL_SERVER_ERROR, "Internal server error")
            }
        };

        (status, message).into_response()
    }
}

impl From<ScreenShareError> for ScreenShareAppError {
    fn from(err: ScreenShareError) -> Self {
        Self(err)
    }
}
