//! LiveKit integration module
//!
//! Handles LiveKit configuration and access token generation.

use livekit_api::access_token::{AccessToken, VideoGrants};
use std::env;
use thiserror::Error;

/// LiveKit API key name (hardcoded to match livekit.prod.yaml webhook configuration)
const LIVEKIT_API_KEY: &str = "commune-api";

#[derive(Debug, Error)]
pub enum LiveKitError {
    #[error("Missing environment variable: {0}")]
    MissingEnv(String),
    #[error("Token generation failed: {0}")]
    TokenError(String),
}

/// LiveKit configuration loaded from environment
#[derive(Clone, Debug)]
pub struct LiveKitConfig {
    pub url: String,
    pub api_key: String,
    pub api_secret: String,
}

impl LiveKitConfig {
    /// Load configuration from environment variables
    ///
    /// Note: The API key name is hardcoded as "commune-api" to match the
    /// configuration in livekit.prod.yaml. Only the API secret needs to be
    /// provided via environment variable.
    pub fn from_env() -> Result<Self, LiveKitError> {
        Ok(Self {
            url: env::var("LIVEKIT_URL")
                .map_err(|_| LiveKitError::MissingEnv("LIVEKIT_URL".to_string()))?,
            api_key: LIVEKIT_API_KEY.to_string(),
            api_secret: env::var("LIVEKIT_API_SECRET")
                .map_err(|_| LiveKitError::MissingEnv("LIVEKIT_API_SECRET".to_string()))?,
        })
    }
}

/// Token generator for LiveKit rooms
pub struct TokenGenerator {
    config: LiveKitConfig,
}

impl TokenGenerator {
    pub fn new(config: LiveKitConfig) -> Self {
        Self { config }
    }

    /// Generate an access token for a user to join a room
    ///
    /// # Arguments
    /// * `user_id` - The user's unique identifier (becomes participant identity)
    /// * `username` - The user's display name
    /// * `room_name` - The room to join (typically the channel ID)
    /// * `can_publish` - Whether the user can publish audio/video (SPEAK permission)
    /// * `can_subscribe` - Whether the user can receive others' streams (usually true)
    pub fn generate_token(
        &self,
        user_id: &str,
        username: &str,
        room_name: &str,
        can_publish: bool,
        can_subscribe: bool,
    ) -> Result<String, LiveKitError> {
        let grants = VideoGrants {
            room: room_name.to_string(),
            room_join: true,
            can_publish,
            can_subscribe,
            can_publish_data: true, // Allow data channel for events
            ..Default::default()
        };

        let token = AccessToken::with_api_key(&self.config.api_key, &self.config.api_secret)
            .with_identity(user_id)
            .with_name(username)
            .with_grants(grants)
            .with_ttl(std::time::Duration::from_secs(3600)) // 1 hour TTL
            .to_jwt()
            .map_err(|e| LiveKitError::TokenError(e.to_string()))?;

        Ok(token)
    }

    /// Get the LiveKit server URL
    pub fn url(&self) -> &str {
        &self.config.url
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_token_generator() {
        // Set up test environment
        // Note: LIVEKIT_API_KEY is no longer read from env (hardcoded as "commune-api")
        std::env::set_var("LIVEKIT_URL", "ws://localhost:7880");
        std::env::set_var("LIVEKIT_API_SECRET", "secret");

        let config = LiveKitConfig::from_env().unwrap();

        // Verify the hardcoded key name is used
        assert_eq!(config.api_key, "commune-api");

        let generator = TokenGenerator::new(config);

        let token = generator
            .generate_token("user123", "TestUser", "channel456", true, true)
            .unwrap();

        // Token should be a valid JWT (3 parts separated by dots)
        assert_eq!(token.split('.').count(), 3);
    }
}
