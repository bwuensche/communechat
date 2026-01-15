# Audio Notification Sounds (F018)

This directory contains sound files for audio notifications.

## Required Files

All sounds should be MP3 format, < 500ms duration, normalized to -3dB peak.

| File | Purpose | Character |
|------|---------|-----------|
| `message-send.mp3` | Message sent confirmation | Soft "pop" |
| `message-receive.mp3` | New message notification | Gentle chime |
| `mention.mp3` | @mention alert | Higher-pitched ping |
| `dm-receive.mp3` | Direct message | Warm, personal tone |
| `voice-join.mp3` | User joined voice | Welcoming entrance |
| `voice-leave.mp3` | User left voice | Subtle departure |
| `voice-connected.mp3` | You joined voice | Connection confirm |
| `reaction-add.mp3` | Reaction received | Subtle pop |
| `thread-reply.mp3` | Thread reply | Soft ping |
| `upload-complete.mp3` | Upload finished | Success chime |
| `error.mp3` | Error notification | Soft alert |

## Sound Design Guidelines

- **Style**: Playful & Distinct (like Discord)
- **Duration**: 100-400ms ideal
- **Volume**: Normalized, consistent across all files
- **Format**: MP3 128kbps, 44.1kHz

## Sourcing Options

1. **Create custom sounds**: Use tools like Audacity, BFXR, or SFXR
2. **Free resources**: Freesound.org (CC0 license), Zapsplat (free tier)
3. **Premium packs**: AudioJungle notification sound packs

## Current Status

Placeholder files are included for development. Replace with production sounds before release.
