//! Live streaming module (F014)
//!
//! Manages live stream state, viewers, and chat in Redis.
//! Extends screen share with viewer tracking and stream chat.

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::IntoResponse,
    Json,
};
use redis::AsyncCommands;
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use thiserror::Error;
use uuid::Uuid;

use crate::screen::force_stop_screen_share;
use crate::voice::{participants_key, PARTICIPANT_HASH_TTL_SECONDS};
use crate::AppState;

/// Maximum number of viewers per stream
const MAX_VIEWERS: usize = 25;

/// Maximum chat messages to keep in history
const MAX_CHAT_MESSAGES: i64 = 200;

/// Maximum stream title length
const MAX_TITLE_LENGTH: usize = 200;

/// Maximum chat message content length
const MAX_CHAT_CONTENT_LENGTH: usize = 2000;

/// TTL for stream keys (8 hours) - safety net for orphaned streams
/// Normal cleanup happens via force_end_stream on disconnect, but this
/// ensures streams are cleaned up even if cleanup fails
const STREAM_TTL_SECONDS: i64 = 8 * 60 * 60;

#[derive(Debug, Error)]
pub enum StreamError {
    #[error("Redis error: {0}")]
    Redis(#[from] redis::RedisError),
    #[error("Serialization error: {0}")]
    Serialization(#[from] serde_json::Error),
    #[error("Another user is already streaming in this channel")]
    AlreadyStreaming,
    #[error("User is not in this voice channel")]
    NotInChannel,
    #[error("User is not streaming")]
    NotStreaming,
    #[error("No active stream in this channel")]
    NoStream,
    #[error("Stream is full (max {0} viewers)", MAX_VIEWERS)]
    StreamFull,
    #[error("User is not a viewer")]
    NotViewer,
    #[error("Stream title is too long (max {0} characters)", MAX_TITLE_LENGTH)]
    TitleTooLong,
    #[error("Chat message is empty or too long (max {0} characters)", MAX_CHAT_CONTENT_LENGTH)]
    InvalidContent,
}

/// Stream quality options (same as screen share)
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub enum StreamQuality {
    #[serde(rename = "720p30")]
    Hd720p30,
    #[default]
    #[serde(rename = "1080p30")]
    Hd1080p30,
    #[serde(rename = "1080p60")]
    Hd1080p60,
    #[serde(rename = "1440p30")]
    Qhd1440p30,
    #[serde(rename = "1440p60")]
    Qhd1440p60,
}

/// Live stream metadata stored in Redis
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveStream {
    pub channel_id: String,
    pub streamer_id: String,
    pub streamer_username: String,
    pub title: String,
    pub quality: StreamQuality,
    pub started_at: i64, // Unix timestamp
    pub viewer_count: u32,
}

/// Stream viewer stored in Redis
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamViewer {
    pub user_id: String,
    pub username: String,
    pub avatar_url: Option<String>,
    pub joined_at: i64,
}

/// Stream chat message stored in Redis (ephemeral)
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamChatMessage {
    pub id: String,
    pub channel_id: String,
    pub author_id: String,
    pub author_username: String,
    pub author_avatar_url: Option<String>,
    pub content: String,
    pub created_at: i64,
}

// Request/Response types

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartStreamRequest {
    pub user_id: String,
    pub username: String,
    pub title: Option<String>,
    pub quality: Option<StreamQuality>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EndStreamRequest {
    pub user_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JoinStreamRequest {
    pub user_id: String,
    pub username: String,
    pub avatar_url: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LeaveStreamRequest {
    pub user_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamChatRequest {
    pub user_id: String,
    pub username: String,
    pub avatar_url: Option<String>,
    pub content: String,
}

#[derive(Debug, Deserialize)]
pub struct ChatQueryParams {
    #[serde(default = "default_limit")]
    pub limit: i64,
}

fn default_limit() -> i64 {
    50
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamResponse {
    pub stream: LiveStream,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamStatusResponse {
    pub stream: Option<LiveStream>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JoinStreamResponse {
    pub stream: LiveStream,
    pub viewers: Vec<StreamViewer>,
    pub chat: Vec<StreamChatMessage>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewersResponse {
    pub viewers: Vec<StreamViewer>,
    pub count: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatResponse {
    pub messages: Vec<StreamChatMessage>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessageResponse {
    pub message: StreamChatMessage,
}

#[derive(Debug, Serialize)]
pub struct SuccessResponse {
    pub success: bool,
}

// Redis key functions

fn stream_key(channel_id: &str) -> String {
    format!("stream:{}", channel_id)
}

fn stream_viewers_key(channel_id: &str) -> String {
    format!("stream:{}:viewers", channel_id)
}

fn stream_chat_key(channel_id: &str) -> String {
    format!("stream:{}:chat", channel_id)
}

// Core stream functions

/// Get active stream in a channel
pub async fn get_stream(
    state: &AppState,
    channel_id: &str,
) -> Result<Option<LiveStream>, StreamError> {
    let mut conn = state.redis.get_multiplexed_async_connection().await?;
    let json: Option<String> = conn.get(stream_key(channel_id)).await?;

    match json {
        Some(j) => Ok(Some(serde_json::from_str(&j)?)),
        None => Ok(None),
    }
}

/// Start a live stream (enforces single-streamer rule)
pub async fn start_stream(
    state: &AppState,
    channel_id: &str,
    user_id: &str,
    username: &str,
    title: Option<String>,
    quality: Option<StreamQuality>,
) -> Result<LiveStream, StreamError> {
    // Validate title length if provided
    if let Some(ref t) = title {
        if t.len() > MAX_TITLE_LENGTH {
            return Err(StreamError::TitleTooLong);
        }
    }

    let mut conn = state.redis.get_multiplexed_async_connection().await?;

    // Check if user is in channel
    let participant_key = participants_key(channel_id);
    let is_in_channel: bool = conn.hexists(&participant_key, user_id).await?;
    if !is_in_channel {
        return Err(StreamError::NotInChannel);
    }

    // Stop any existing screen share first (mutual exclusion with screen share)
    let _ = force_stop_screen_share(state, channel_id, user_id).await;

    let key = stream_key(channel_id);

    // Try to set stream atomically with SETNX
    let stream = LiveStream {
        channel_id: channel_id.to_string(),
        streamer_id: user_id.to_string(),
        streamer_username: username.to_string(),
        title: title.unwrap_or_else(|| format!("{}'s stream", username)),
        quality: quality.unwrap_or_default(),
        started_at: chrono::Utc::now().timestamp(),
        viewer_count: 0,
    };

    let json = serde_json::to_string(&stream)?;
    let was_set: bool = conn.set_nx(&key, &json).await?;
    if !was_set {
        // Check if existing streamer is the same user (allow re-start)
        let existing: Option<String> = conn.get(&key).await?;
        if let Some(existing_json) = existing {
            let existing_stream: LiveStream = serde_json::from_str(&existing_json)?;
            if existing_stream.streamer_id != user_id {
                return Err(StreamError::AlreadyStreaming);
            }
        }
    }

    // Set TTL on stream key as safety net for orphaned streams
    conn.expire::<_, ()>(&key, STREAM_TTL_SECONDS).await?;

    // Update participant's streaming state
    let participant_json: Option<String> = conn.hget(&participant_key, user_id).await?;
    if let Some(pjson) = participant_json {
        let mut participant: serde_json::Value = serde_json::from_str(&pjson)?;
        participant["streaming"] = serde_json::Value::Bool(true);
        conn.hset::<_, _, _, ()>(&participant_key, user_id, participant.to_string())
            .await?;
        conn.expire::<_, ()>(&participant_key, PARTICIPANT_HASH_TTL_SECONDS).await?;
    }

    tracing::info!(
        channel_id = %channel_id,
        user_id = %user_id,
        title = %stream.title,
        "Stream started"
    );

    Ok(stream)
}

/// End a live stream
pub async fn end_stream(
    state: &AppState,
    channel_id: &str,
    user_id: &str,
) -> Result<(), StreamError> {
    let mut conn = state.redis.get_multiplexed_async_connection().await?;
    let key = stream_key(channel_id);

    // Verify user is the current streamer
    let json: Option<String> = conn.get(&key).await?;
    match json {
        Some(j) => {
            let stream: LiveStream = serde_json::from_str(&j)?;
            if stream.streamer_id != user_id {
                return Err(StreamError::NotStreaming);
            }
        }
        None => return Err(StreamError::NoStream),
    }

    // Clean up all stream keys
    let viewers_key = stream_viewers_key(channel_id);
    let chat_key = stream_chat_key(channel_id);

    conn.del::<_, ()>(&key).await?;
    conn.del::<_, ()>(&viewers_key).await?;
    conn.del::<_, ()>(&chat_key).await?;

    // Update participant's streaming state
    let participant_key = participants_key(channel_id);
    let participant_json: Option<String> = conn.hget(&participant_key, user_id).await?;
    if let Some(pjson) = participant_json {
        let mut participant: serde_json::Value = serde_json::from_str(&pjson)?;
        participant["streaming"] = serde_json::Value::Bool(false);
        conn.hset::<_, _, _, ()>(&participant_key, user_id, participant.to_string())
            .await?;
        conn.expire::<_, ()>(&participant_key, PARTICIPANT_HASH_TTL_SECONDS).await?;
    }

    tracing::info!(
        channel_id = %channel_id,
        user_id = %user_id,
        "Stream ended"
    );

    Ok(())
}

/// Force end stream (called on disconnect)
pub async fn force_end_stream(
    state: &AppState,
    channel_id: &str,
    user_id: &str,
) -> Result<(), StreamError> {
    let mut conn = state.redis.get_multiplexed_async_connection().await?;
    let key = stream_key(channel_id);

    // Only end if this user is the streamer
    let json: Option<String> = conn.get(&key).await?;
    if let Some(j) = json {
        let stream: LiveStream = serde_json::from_str(&j)?;
        if stream.streamer_id == user_id {
            // Clean up all stream keys
            let viewers_key = stream_viewers_key(channel_id);
            let chat_key = stream_chat_key(channel_id);

            conn.del::<_, ()>(&key).await?;
            conn.del::<_, ()>(&viewers_key).await?;
            conn.del::<_, ()>(&chat_key).await?;

            tracing::info!(
                channel_id = %channel_id,
                user_id = %user_id,
                "Stream force ended on disconnect"
            );
        }
    }

    Ok(())
}

/// Join stream as viewer
pub async fn join_stream(
    state: &AppState,
    channel_id: &str,
    user_id: &str,
    username: &str,
    avatar_url: Option<String>,
) -> Result<(LiveStream, Vec<StreamViewer>, Vec<StreamChatMessage>), StreamError> {
    let mut conn = state.redis.get_multiplexed_async_connection().await?;

    // Check if user is in voice channel
    let participant_key = participants_key(channel_id);
    let is_in_channel: bool = conn.hexists(&participant_key, user_id).await?;
    if !is_in_channel {
        return Err(StreamError::NotInChannel);
    }

    // Get stream
    let stream_key = stream_key(channel_id);
    let stream_json: Option<String> = conn.get(&stream_key).await?;
    let mut stream: LiveStream = match stream_json {
        Some(j) => serde_json::from_str(&j)?,
        None => return Err(StreamError::NoStream),
    };

    // Don't add streamer as viewer
    if stream.streamer_id == user_id {
        let viewers = get_viewers(state, channel_id).await?;
        let chat = get_recent_chat(state, channel_id, 50).await?;
        return Ok((stream, viewers, chat));
    }

    let viewers_key = stream_viewers_key(channel_id);

    // Create viewer object
    let viewer = StreamViewer {
        user_id: user_id.to_string(),
        username: username.to_string(),
        avatar_url,
        joined_at: chrono::Utc::now().timestamp(),
    };
    let viewer_json = serde_json::to_string(&viewer)?;

    // Atomic check-and-add using Lua script to prevent race condition
    // Returns: -1 if full, otherwise the new viewer count
    let lua_script = redis::Script::new(
        r#"
        local viewers_key = KEYS[1]
        local max_viewers = tonumber(ARGV[1])
        local user_id = ARGV[2]
        local viewer_json = ARGV[3]
        local ttl = tonumber(ARGV[4])

        -- Check if already a viewer (idempotent)
        if redis.call('HEXISTS', viewers_key, user_id) == 1 then
            return redis.call('HLEN', viewers_key)
        end

        -- Check count before adding
        local count = redis.call('HLEN', viewers_key)
        if count >= max_viewers then
            return -1
        end

        -- Add viewer and set TTL
        redis.call('HSET', viewers_key, user_id, viewer_json)
        redis.call('EXPIRE', viewers_key, ttl)

        return count + 1
        "#,
    );

    let result: i32 = lua_script
        .key(&viewers_key)
        .arg(MAX_VIEWERS)
        .arg(user_id)
        .arg(&viewer_json)
        .arg(STREAM_TTL_SECONDS)
        .invoke_async(&mut conn)
        .await?;

    if result < 0 {
        return Err(StreamError::StreamFull);
    }

    let new_count = result as u32;
    stream.viewer_count = new_count;
    conn.set::<_, _, ()>(&stream_key, serde_json::to_string(&stream)?)
        .await?;

    // Refresh stream TTL on activity
    conn.expire::<_, ()>(&stream_key, STREAM_TTL_SECONDS).await?;

    // Get all viewers
    let viewers = get_viewers(state, channel_id).await?;

    // Get recent chat
    let chat = get_recent_chat(state, channel_id, 50).await?;

    tracing::info!(
        channel_id = %channel_id,
        user_id = %user_id,
        viewer_count = new_count,
        "Viewer joined stream"
    );

    Ok((stream, viewers, chat))
}

/// Leave stream as viewer
pub async fn leave_stream(
    state: &AppState,
    channel_id: &str,
    user_id: &str,
) -> Result<u32, StreamError> {
    let mut conn = state.redis.get_multiplexed_async_connection().await?;

    let stream_key = stream_key(channel_id);
    let viewers_key = stream_viewers_key(channel_id);

    // Remove viewer
    let removed: i32 = conn.hdel(&viewers_key, user_id).await?;
    if removed == 0 {
        return Err(StreamError::NotViewer);
    }

    // Update viewer count in stream
    let new_count: u32 = conn.hlen(&viewers_key).await?;
    let stream_json: Option<String> = conn.get(&stream_key).await?;
    if let Some(j) = stream_json {
        let mut stream: LiveStream = serde_json::from_str(&j)?;
        stream.viewer_count = new_count;
        conn.set::<_, _, ()>(&stream_key, serde_json::to_string(&stream)?)
            .await?;
    }

    tracing::info!(
        channel_id = %channel_id,
        user_id = %user_id,
        viewer_count = new_count,
        "Viewer left stream"
    );

    Ok(new_count)
}

/// Force remove viewer (called on disconnect)
pub async fn force_leave_stream(
    state: &AppState,
    channel_id: &str,
    user_id: &str,
) -> Result<(), StreamError> {
    let mut conn = state.redis.get_multiplexed_async_connection().await?;

    let stream_key = stream_key(channel_id);
    let viewers_key = stream_viewers_key(channel_id);

    // Try to remove viewer (may not exist)
    let removed: i32 = conn.hdel(&viewers_key, user_id).await?;

    if removed > 0 {
        // Update viewer count in stream
        let new_count: u32 = conn.hlen(&viewers_key).await?;
        let stream_json: Option<String> = conn.get(&stream_key).await?;
        if let Some(j) = stream_json {
            let mut stream: LiveStream = serde_json::from_str(&j)?;
            stream.viewer_count = new_count;
            conn.set::<_, _, ()>(&stream_key, serde_json::to_string(&stream)?)
                .await?;
        }

        tracing::info!(
            channel_id = %channel_id,
            user_id = %user_id,
            "Viewer force removed on disconnect"
        );
    }

    Ok(())
}

/// Get all viewers
pub async fn get_viewers(
    state: &AppState,
    channel_id: &str,
) -> Result<Vec<StreamViewer>, StreamError> {
    let mut conn = state.redis.get_multiplexed_async_connection().await?;
    let key = stream_viewers_key(channel_id);

    let entries: Vec<(String, String)> = conn.hgetall(&key).await?;

    let mut viewers = Vec::with_capacity(entries.len());
    for (_, json) in entries {
        let viewer: StreamViewer = serde_json::from_str(&json)?;
        viewers.push(viewer);
    }

    // Sort by join time
    viewers.sort_by_key(|v| v.joined_at);

    Ok(viewers)
}

/// Send chat message
pub async fn send_chat_message(
    state: &AppState,
    channel_id: &str,
    user_id: &str,
    username: &str,
    avatar_url: Option<String>,
    content: &str,
) -> Result<StreamChatMessage, StreamError> {
    // Validate content length
    let content = content.trim();
    if content.is_empty() || content.len() > MAX_CHAT_CONTENT_LENGTH {
        return Err(StreamError::InvalidContent);
    }

    let mut conn = state.redis.get_multiplexed_async_connection().await?;

    // Check if stream exists
    let stream_key = stream_key(channel_id);
    let exists: bool = conn.exists(&stream_key).await?;
    if !exists {
        return Err(StreamError::NoStream);
    }

    // Check if user is in voice channel (must be to chat)
    let participant_key = participants_key(channel_id);
    let is_in_channel: bool = conn.hexists(&participant_key, user_id).await?;
    if !is_in_channel {
        return Err(StreamError::NotInChannel);
    }

    let message = StreamChatMessage {
        id: Uuid::new_v4().to_string(),
        channel_id: channel_id.to_string(),
        author_id: user_id.to_string(),
        author_username: username.to_string(),
        author_avatar_url: avatar_url,
        content: content.to_string(),
        created_at: chrono::Utc::now().timestamp(),
    };

    let chat_key = stream_chat_key(channel_id);
    let json = serde_json::to_string(&message)?;

    // Push to front of list and trim to max size
    conn.lpush::<_, _, ()>(&chat_key, &json).await?;
    conn.ltrim::<_, ()>(&chat_key, 0, (MAX_CHAT_MESSAGES - 1) as isize)
        .await?;

    // Set TTL on chat key (same as stream)
    conn.expire::<_, ()>(&chat_key, STREAM_TTL_SECONDS).await?;

    // Refresh stream TTL on activity
    conn.expire::<_, ()>(&stream_key, STREAM_TTL_SECONDS).await?;

    Ok(message)
}

/// Get recent chat messages
pub async fn get_recent_chat(
    state: &AppState,
    channel_id: &str,
    limit: i64,
) -> Result<Vec<StreamChatMessage>, StreamError> {
    let mut conn = state.redis.get_multiplexed_async_connection().await?;
    let key = stream_chat_key(channel_id);

    let limit = limit.min(MAX_CHAT_MESSAGES) as isize;
    let entries: Vec<String> = conn.lrange(&key, 0, limit - 1).await?;

    let mut messages = Vec::with_capacity(entries.len());
    for json in entries {
        let msg: StreamChatMessage = serde_json::from_str(&json)?;
        messages.push(msg);
    }

    // Reverse to get chronological order (oldest first)
    messages.reverse();

    Ok(messages)
}

// HTTP Handlers

/// POST /rooms/:channel_id/stream/start
pub async fn start_handler(
    State(state): State<Arc<AppState>>,
    Path(channel_id): Path<String>,
    Json(req): Json<StartStreamRequest>,
) -> Result<Json<StreamResponse>, StreamAppError> {
    let stream = start_stream(
        &state,
        &channel_id,
        &req.user_id,
        &req.username,
        req.title,
        req.quality,
    )
    .await?;
    Ok(Json(StreamResponse { stream }))
}

/// POST /rooms/:channel_id/stream/end
pub async fn end_handler(
    State(state): State<Arc<AppState>>,
    Path(channel_id): Path<String>,
    Json(req): Json<EndStreamRequest>,
) -> Result<Json<SuccessResponse>, StreamAppError> {
    end_stream(&state, &channel_id, &req.user_id).await?;
    Ok(Json(SuccessResponse { success: true }))
}

/// GET /rooms/:channel_id/stream
pub async fn get_handler(
    State(state): State<Arc<AppState>>,
    Path(channel_id): Path<String>,
) -> Result<Json<StreamStatusResponse>, StreamAppError> {
    let stream = get_stream(&state, &channel_id).await?;
    Ok(Json(StreamStatusResponse { stream }))
}

/// GET /rooms/:channel_id/stream/viewers
pub async fn viewers_handler(
    State(state): State<Arc<AppState>>,
    Path(channel_id): Path<String>,
) -> Result<Json<ViewersResponse>, StreamAppError> {
    let viewers = get_viewers(&state, &channel_id).await?;
    let count = viewers.len() as u32;
    Ok(Json(ViewersResponse { viewers, count }))
}

/// POST /rooms/:channel_id/stream/join
pub async fn join_handler(
    State(state): State<Arc<AppState>>,
    Path(channel_id): Path<String>,
    Json(req): Json<JoinStreamRequest>,
) -> Result<Json<JoinStreamResponse>, StreamAppError> {
    let (stream, viewers, chat) = join_stream(
        &state,
        &channel_id,
        &req.user_id,
        &req.username,
        req.avatar_url,
    )
    .await?;
    Ok(Json(JoinStreamResponse {
        stream,
        viewers,
        chat,
    }))
}

/// POST /rooms/:channel_id/stream/leave
pub async fn leave_handler(
    State(state): State<Arc<AppState>>,
    Path(channel_id): Path<String>,
    Json(req): Json<LeaveStreamRequest>,
) -> Result<Json<SuccessResponse>, StreamAppError> {
    leave_stream(&state, &channel_id, &req.user_id).await?;
    Ok(Json(SuccessResponse { success: true }))
}

/// POST /rooms/:channel_id/stream/chat
pub async fn chat_handler(
    State(state): State<Arc<AppState>>,
    Path(channel_id): Path<String>,
    Json(req): Json<StreamChatRequest>,
) -> Result<Json<ChatMessageResponse>, StreamAppError> {
    let message = send_chat_message(
        &state,
        &channel_id,
        &req.user_id,
        &req.username,
        req.avatar_url,
        &req.content,
    )
    .await?;
    Ok(Json(ChatMessageResponse { message }))
}

/// GET /rooms/:channel_id/stream/chat
pub async fn chat_history_handler(
    State(state): State<Arc<AppState>>,
    Path(channel_id): Path<String>,
    Query(params): Query<ChatQueryParams>,
) -> Result<Json<ChatResponse>, StreamAppError> {
    let messages = get_recent_chat(&state, &channel_id, params.limit).await?;
    Ok(Json(ChatResponse { messages }))
}

// Error handling

/// JSON error response with code for proper error handling
#[derive(Debug, Serialize)]
pub struct ErrorResponse {
    pub code: &'static str,
    pub message: &'static str,
}

pub struct StreamAppError(StreamError);

impl IntoResponse for StreamAppError {
    fn into_response(self) -> axum::response::Response {
        let (status, code, message) = match &self.0 {
            StreamError::AlreadyStreaming => {
                (StatusCode::CONFLICT, "ALREADY_STREAMING", "Another user is already streaming")
            }
            StreamError::NotInChannel => {
                (StatusCode::BAD_REQUEST, "NOT_IN_CHANNEL", "User is not in this voice channel")
            }
            StreamError::NotStreaming => {
                (StatusCode::NOT_FOUND, "NOT_STREAMING", "User is not streaming")
            }
            StreamError::NoStream => {
                (StatusCode::NOT_FOUND, "NO_STREAM", "No active stream in this channel")
            }
            StreamError::StreamFull => {
                (StatusCode::CONFLICT, "STREAM_FULL", "Stream is full")
            }
            StreamError::NotViewer => {
                (StatusCode::NOT_FOUND, "NOT_VIEWER", "User is not a viewer")
            }
            StreamError::TitleTooLong => {
                (StatusCode::BAD_REQUEST, "TITLE_TOO_LONG", "Stream title is too long")
            }
            StreamError::InvalidContent => {
                (StatusCode::BAD_REQUEST, "INVALID_CONTENT", "Chat message is empty or too long")
            }
            StreamError::Redis(e) => {
                tracing::error!("Redis error: {:?}", e);
                (StatusCode::INTERNAL_SERVER_ERROR, "INTERNAL_ERROR", "Internal server error")
            }
            StreamError::Serialization(e) => {
                tracing::error!("Serialization error: {:?}", e);
                (StatusCode::INTERNAL_SERVER_ERROR, "INTERNAL_ERROR", "Internal server error")
            }
        };

        (status, Json(ErrorResponse { code, message })).into_response()
    }
}

impl From<StreamError> for StreamAppError {
    fn from(err: StreamError) -> Self {
        Self(err)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_redis_keys() {
        assert_eq!(stream_key("chan_123"), "stream:chan_123");
        assert_eq!(stream_viewers_key("chan_123"), "stream:chan_123:viewers");
        assert_eq!(stream_chat_key("chan_123"), "stream:chan_123:chat");
    }

    #[test]
    fn test_stream_quality_default() {
        let quality: StreamQuality = Default::default();
        matches!(quality, StreamQuality::Hd1080p30);
    }

    #[test]
    fn test_stream_ttl_is_reasonable() {
        // TTL should be between 1 hour and 24 hours for safety
        assert!(STREAM_TTL_SECONDS >= 3600, "TTL should be at least 1 hour");
        assert!(STREAM_TTL_SECONDS <= 86400, "TTL should be at most 24 hours");
    }

    #[test]
    fn test_max_viewers_limit() {
        assert_eq!(MAX_VIEWERS, 25);
    }

    #[test]
    fn test_max_chat_messages_limit() {
        assert_eq!(MAX_CHAT_MESSAGES, 200);
    }

    #[test]
    fn test_live_stream_serialization() {
        let stream = LiveStream {
            channel_id: "chan_123".to_string(),
            streamer_id: "user_456".to_string(),
            streamer_username: "TestUser".to_string(),
            title: "Test Stream".to_string(),
            quality: StreamQuality::Hd1080p30,
            started_at: 1704067200,
            viewer_count: 5,
        };

        let json = serde_json::to_string(&stream).unwrap();
        assert!(json.contains("chan_123"));
        assert!(json.contains("user_456"));
        assert!(json.contains("1080p30"));

        // Verify round-trip
        let parsed: LiveStream = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed.channel_id, stream.channel_id);
        assert_eq!(parsed.viewer_count, 5);
    }

    #[test]
    fn test_stream_viewer_serialization() {
        let viewer = StreamViewer {
            user_id: "user_123".to_string(),
            username: "Viewer1".to_string(),
            avatar_url: Some("https://example.com/avatar.png".to_string()),
            joined_at: 1704067200,
        };

        let json = serde_json::to_string(&viewer).unwrap();
        assert!(json.contains("user_123"));
        assert!(json.contains("Viewer1"));

        let parsed: StreamViewer = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed.user_id, viewer.user_id);
        assert!(parsed.avatar_url.is_some());
    }

    #[test]
    fn test_stream_chat_message_serialization() {
        let message = StreamChatMessage {
            id: "msg_123".to_string(),
            channel_id: "chan_456".to_string(),
            author_id: "user_789".to_string(),
            author_username: "ChatUser".to_string(),
            author_avatar_url: None,
            content: "Hello stream!".to_string(),
            created_at: 1704067200,
        };

        let json = serde_json::to_string(&message).unwrap();
        assert!(json.contains("msg_123"));
        assert!(json.contains("Hello stream!"));

        let parsed: StreamChatMessage = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed.content, "Hello stream!");
        assert!(parsed.author_avatar_url.is_none());
    }

    #[test]
    fn test_stream_quality_serialization() {
        let q720 = StreamQuality::Hd720p30;
        let q1080 = StreamQuality::Hd1080p30;
        let q1080_60 = StreamQuality::Hd1080p60;

        assert_eq!(serde_json::to_string(&q720).unwrap(), "\"720p30\"");
        assert_eq!(serde_json::to_string(&q1080).unwrap(), "\"1080p30\"");
        assert_eq!(serde_json::to_string(&q1080_60).unwrap(), "\"1080p60\"");

        // Verify deserialization
        let parsed: StreamQuality = serde_json::from_str("\"720p30\"").unwrap();
        matches!(parsed, StreamQuality::Hd720p30);
    }

    #[test]
    fn test_error_response_serialization() {
        let error = ErrorResponse {
            code: "TEST_ERROR",
            message: "Test error message",
        };

        let json = serde_json::to_string(&error).unwrap();
        assert!(json.contains("TEST_ERROR"));
        assert!(json.contains("Test error message"));
    }

    #[test]
    fn test_stream_error_display() {
        let error = StreamError::AlreadyStreaming;
        assert!(error.to_string().contains("already streaming"));

        let error = StreamError::StreamFull;
        assert!(error.to_string().contains("full"));
        assert!(error.to_string().contains("25")); // MAX_VIEWERS
    }
}
