//! Voice room handling module
//!
//! Manages voice channel state in Redis and provides HTTP handlers.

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

use crate::AppState;

/// TTL for the voice participants hash in Redis (1 hour).
/// This is a safety net for when all cleanup mechanisms (leave handler,
/// WebSocket disconnect, LiveKit webhooks) fail. Refreshed on every write.
pub const PARTICIPANT_HASH_TTL_SECONDS: i64 = 3600;

#[derive(Debug, Error)]
pub enum VoiceError {
    #[error("Redis error: {0}")]
    Redis(#[from] redis::RedisError),
    #[error("Serialization error: {0}")]
    Serialization(#[from] serde_json::Error),
    #[error("User not in channel")]
    #[allow(dead_code)]
    NotInChannel,
}

/// Voice participant state stored in Redis
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceParticipant {
    pub user_id: String,
    pub username: String,
    pub muted: bool,
    pub deafened: bool,
    pub streaming: bool,
    pub speaking: bool,
    pub joined_at: i64, // Unix timestamp
}

/// Request to join a voice channel
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JoinRequest {
    pub user_id: String,
    pub username: String,
    pub can_speak: bool,
}

/// Response when joining a voice channel
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JoinResponse {
    pub token: String,
    pub url: String,
    pub participants: Vec<VoiceParticipant>,
}

/// Response with current participants
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ParticipantsResponse {
    pub participants: Vec<VoiceParticipant>,
}

/// Request to leave a voice channel
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LeaveRequest {
    pub user_id: String,
}

/// Response when leaving
#[derive(Debug, Serialize)]
pub struct LeaveResponse {
    pub success: bool,
}

/// Redis key for voice channel participants
pub fn participants_key(channel_id: &str) -> String {
    format!("voice:{}:participants", channel_id)
}

/// Get all participants in a voice channel
pub async fn get_participants(
    state: &AppState,
    channel_id: &str,
) -> Result<Vec<VoiceParticipant>, VoiceError> {
    let mut conn = state.redis.get_multiplexed_async_connection().await?;
    let key = participants_key(channel_id);

    let entries: Vec<(String, String)> = conn.hgetall(&key).await?;

    let mut participants = Vec::with_capacity(entries.len());
    for (_, json) in entries {
        let participant: VoiceParticipant = serde_json::from_str(&json)?;
        participants.push(participant);
    }

    // Sort by join time
    participants.sort_by_key(|p| p.joined_at);

    Ok(participants)
}

/// Add a participant to a voice channel
pub async fn add_participant(
    state: &AppState,
    channel_id: &str,
    participant: &VoiceParticipant,
) -> Result<(), VoiceError> {
    let mut conn = state.redis.get_multiplexed_async_connection().await?;
    let key = participants_key(channel_id);
    let json = serde_json::to_string(participant)?;

    conn.hset::<_, _, _, ()>(&key, &participant.user_id, json)
        .await?;

    // Set TTL on the entire participants hash as a safety net
    // Refreshed on every write to keep active channels alive
    conn.expire::<_, ()>(&key, PARTICIPANT_HASH_TTL_SECONDS).await?;

    Ok(())
}

/// Remove a participant from a voice channel
pub async fn remove_participant(
    state: &AppState,
    channel_id: &str,
    user_id: &str,
) -> Result<bool, VoiceError> {
    let mut conn = state.redis.get_multiplexed_async_connection().await?;
    let key = participants_key(channel_id);

    let removed: i32 = conn.hdel(&key, user_id).await?;

    // Refresh TTL for remaining participants
    if removed > 0 {
        conn.expire::<_, ()>(&key, PARTICIPANT_HASH_TTL_SECONDS).await?;
    }

    Ok(removed > 0)
}

// HTTP Handlers

/// POST /rooms/:channel_id/join
pub async fn join_handler(
    State(state): State<Arc<AppState>>,
    Path(channel_id): Path<String>,
    Json(req): Json<JoinRequest>,
) -> Result<Json<JoinResponse>, AppError> {
    // Generate LiveKit token
    let token = state
        .token_generator
        .generate_token(
            &req.user_id,
            &req.username,
            &channel_id,
            req.can_speak,
            true, // can_subscribe
        )
        .map_err(|e| AppError::internal(e.to_string()))?;

    // Create participant record
    let participant = VoiceParticipant {
        user_id: req.user_id.clone(),
        username: req.username,
        muted: false,
        deafened: false,
        streaming: false,
        speaking: false,
        joined_at: chrono::Utc::now().timestamp(),
    };

    // Add to Redis
    add_participant(&state, &channel_id, &participant).await?;

    // Get current participants (including the new one)
    let participants = get_participants(&state, &channel_id).await?;

    Ok(Json(JoinResponse {
        token,
        url: state.token_generator.url().to_string(),
        participants,
    }))
}

/// POST /rooms/:channel_id/leave
pub async fn leave_handler(
    State(state): State<Arc<AppState>>,
    Path(channel_id): Path<String>,
    Json(req): Json<LeaveRequest>,
) -> Result<Json<LeaveResponse>, AppError> {
    // Clean up screen share if user was sharing (F007)
    let _ = crate::screen::force_stop_screen_share(&state, &channel_id, &req.user_id).await;

    // Clean up stream state if user was streaming or viewing (F014)
    let _ = crate::stream::force_end_stream(&state, &channel_id, &req.user_id).await;
    let _ = crate::stream::force_leave_stream(&state, &channel_id, &req.user_id).await;

    let removed = remove_participant(&state, &channel_id, &req.user_id).await?;

    Ok(Json(LeaveResponse { success: removed }))
}

/// GET /rooms/:channel_id/participants
pub async fn participants_handler(
    State(state): State<Arc<AppState>>,
    Path(channel_id): Path<String>,
) -> Result<Json<ParticipantsResponse>, AppError> {
    let participants = get_participants(&state, &channel_id).await?;

    Ok(Json(ParticipantsResponse { participants }))
}

// Error handling

pub struct AppError(anyhow::Error);

impl IntoResponse for AppError {
    fn into_response(self) -> axum::response::Response {
        tracing::error!("Application error: {:?}", self.0);

        let (status, message) = match self.0.downcast_ref::<VoiceError>() {
            Some(VoiceError::NotInChannel) => (StatusCode::NOT_FOUND, "User not in channel"),
            _ => (StatusCode::INTERNAL_SERVER_ERROR, "Internal server error"),
        };

        (status, message).into_response()
    }
}

impl AppError {
    pub fn internal(msg: impl Into<String>) -> Self {
        Self(anyhow::anyhow!(msg.into()))
    }

}

impl<E: Into<anyhow::Error>> From<E> for AppError {
    fn from(err: E) -> Self {
        Self(err.into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_participant_hash_ttl_is_one_hour() {
        assert_eq!(PARTICIPANT_HASH_TTL_SECONDS, 3600);
    }

    #[test]
    fn test_participant_hash_ttl_is_reasonable() {
        // TTL should be between 30 minutes and 24 hours
        assert!(PARTICIPANT_HASH_TTL_SECONDS >= 1800, "TTL should be at least 30 minutes");
        assert!(PARTICIPANT_HASH_TTL_SECONDS <= 86400, "TTL should be at most 24 hours");
    }

    #[test]
    fn test_participants_key_format() {
        assert_eq!(participants_key("chan_123"), "voice:chan_123:participants");
    }
}
