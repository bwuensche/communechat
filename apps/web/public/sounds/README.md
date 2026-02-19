# Audio Notification Sounds (F018)

This directory contains procedurally generated sound files for audio notifications.

## Sound Files

All sounds are WAV format, normalized to -3dB peak.

| File                  | Purpose                   | Duration |
| --------------------- | ------------------------- | -------- |
| `message-send.wav`    | Message sent confirmation | 180ms    |
| `message-receive.wav` | New message notification  | 150ms    |
| `mention.wav`         | @mention alert            | 280ms    |
| `dm-receive.wav`      | Direct message            | 250ms    |
| `voice-join.wav`      | User joined voice         | 310ms    |
| `voice-leave.wav`     | User left voice           | 200ms    |
| `voice-connected.wav` | You joined voice          | 250ms    |
| `reaction-add.wav`    | Reaction received         | 60ms     |
| `thread-reply.wav`    | Thread reply              | 120ms    |
| `upload-complete.wav` | Upload finished           | 310ms    |
| `error.wav`           | Error notification        | 300ms    |

## Regenerating Sounds

Sounds are generated using procedural audio synthesis:

```bash
bun run scripts/generate-notification-sounds.ts
```

## Converting to MP3 (Optional)

For smaller file sizes in production, convert to MP3 using ffmpeg:

```bash
for f in apps/web/public/sounds/*.wav; do
  ffmpeg -i "$f" -codec:a libmp3lame -qscale:a 2 "${f%.wav}.mp3"
done
```

Then update `packages/types/src/audio/index.ts` to use `.mp3` extensions.

## Sound Design

- **Style**: Clean, minimal notification tones
- **Duration**: 60-310ms
- **Volume**: Normalized to -3dB peak
- **Format**: 16-bit WAV, 44.1kHz mono
