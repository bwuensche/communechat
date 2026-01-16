/**
 * Procedural Notification Sound Generator (F027)
 *
 * Generates 11 notification sounds using pure audio synthesis.
 * Outputs WAV files that can be used directly or converted to MP3.
 *
 * Usage:
 *   bun run scripts/generate-notification-sounds.ts
 *
 * Output:
 *   apps/web/public/sounds/*.wav (or *.mp3 if ffmpeg available)
 */

import { writeFileSync, mkdirSync, existsSync } from 'fs';
import { join } from 'path';

// Audio parameters
const SAMPLE_RATE = 44100;
const BIT_DEPTH = 16;

// Sound configurations
interface SoundConfig {
  name: string;
  filename: string;
  generator: () => Float32Array;
}

/**
 * Generate a sine wave
 */
function sine(frequency: number, duration: number, sampleRate = SAMPLE_RATE): Float32Array {
  const samples = Math.floor(duration * sampleRate);
  const buffer = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    buffer[i] = Math.sin(2 * Math.PI * frequency * i / sampleRate);
  }
  return buffer;
}

/**
 * Generate a triangle wave
 */
function triangle(frequency: number, duration: number, sampleRate = SAMPLE_RATE): Float32Array {
  const samples = Math.floor(duration * sampleRate);
  const buffer = new Float32Array(samples);
  const period = sampleRate / frequency;
  for (let i = 0; i < samples; i++) {
    const phase = (i % period) / period;
    buffer[i] = phase < 0.5 ? 4 * phase - 1 : 3 - 4 * phase;
  }
  return buffer;
}

/**
 * Apply exponential decay envelope
 */
function applyDecay(buffer: Float32Array, decayTime: number): Float32Array {
  const samples = buffer.length;
  const decaySamples = decayTime * SAMPLE_RATE;
  for (let i = 0; i < samples; i++) {
    const envelope = Math.exp(-3 * i / decaySamples);
    buffer[i] *= envelope;
  }
  return buffer;
}

/**
 * Apply attack-decay envelope
 */
function applyADEnvelope(buffer: Float32Array, attack: number, decay: number): Float32Array {
  const samples = buffer.length;
  const attackSamples = attack * SAMPLE_RATE;
  const decaySamples = decay * SAMPLE_RATE;

  for (let i = 0; i < samples; i++) {
    let envelope: number;
    if (i < attackSamples) {
      envelope = i / attackSamples;
    } else {
      const decayPhase = (i - attackSamples) / decaySamples;
      envelope = Math.exp(-3 * decayPhase);
    }
    buffer[i] *= envelope;
  }
  return buffer;
}

/**
 * Mix multiple buffers together
 */
function mix(...buffers: Float32Array[]): Float32Array {
  const maxLength = Math.max(...buffers.map(b => b.length));
  const result = new Float32Array(maxLength);

  for (const buffer of buffers) {
    for (let i = 0; i < buffer.length; i++) {
      result[i] += buffer[i];
    }
  }

  // Normalize
  const maxAmp = Math.max(...result.map(Math.abs));
  if (maxAmp > 0) {
    for (let i = 0; i < result.length; i++) {
      result[i] /= maxAmp;
    }
  }

  return result;
}

/**
 * Concatenate buffers in sequence
 */
function concat(...buffers: Float32Array[]): Float32Array {
  const totalLength = buffers.reduce((sum, b) => sum + b.length, 0);
  const result = new Float32Array(totalLength);
  let offset = 0;
  for (const buffer of buffers) {
    result.set(buffer, offset);
    offset += buffer.length;
  }
  return result;
}

/**
 * Add silence
 */
function silence(duration: number): Float32Array {
  return new Float32Array(Math.floor(duration * SAMPLE_RATE));
}

/**
 * Apply volume
 */
function volume(buffer: Float32Array, vol: number): Float32Array {
  const result = new Float32Array(buffer.length);
  for (let i = 0; i < buffer.length; i++) {
    result[i] = buffer[i] * vol;
  }
  return result;
}

/**
 * Create a frequency sweep
 */
function sweep(startFreq: number, endFreq: number, duration: number): Float32Array {
  const samples = Math.floor(duration * SAMPLE_RATE);
  const buffer = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    const t = i / samples;
    const freq = startFreq + (endFreq - startFreq) * t;
    buffer[i] = Math.sin(2 * Math.PI * freq * i / SAMPLE_RATE);
  }
  return buffer;
}

// Sound generators
const SOUNDS: SoundConfig[] = [
  {
    name: 'Message Sent',
    filename: 'message-send.wav',
    generator: () => {
      // Short ascending chime
      const tone1 = applyDecay(sine(880, 0.08), 0.08);
      const tone2 = applyDecay(sine(1174, 0.1), 0.1);
      return concat(tone1, tone2);
    },
  },
  {
    name: 'Message Received',
    filename: 'message-receive.wav',
    generator: () => {
      // Soft notification ping
      const tone = applyDecay(sine(1046, 0.15), 0.15);
      return volume(tone, 0.8);
    },
  },
  {
    name: 'Mention',
    filename: 'mention.wav',
    generator: () => {
      // Distinct two-tone alert
      const tone1 = applyDecay(sine(784, 0.1), 0.1);
      const gap = silence(0.03);
      const tone2 = applyDecay(sine(1046, 0.15), 0.15);
      return concat(tone1, gap, tone2);
    },
  },
  {
    name: 'DM Received',
    filename: 'dm-receive.wav',
    generator: () => {
      // Friendly double-tap
      const tone1 = applyDecay(sine(659, 0.08), 0.08);
      const gap = silence(0.05);
      const tone2 = applyDecay(sine(784, 0.12), 0.12);
      return concat(tone1, gap, tone2);
    },
  },
  {
    name: 'Voice Join',
    filename: 'voice-join.wav',
    generator: () => {
      // Welcoming ascending tone
      const tone1 = applyDecay(sine(523, 0.08), 0.1);
      const tone2 = applyDecay(sine(659, 0.08), 0.1);
      const tone3 = applyDecay(sine(784, 0.15), 0.2);
      return concat(tone1, tone2, tone3);
    },
  },
  {
    name: 'Voice Leave',
    filename: 'voice-leave.wav',
    generator: () => {
      // Subtle descending tone
      const tone1 = applyDecay(sine(659, 0.08), 0.1);
      const tone2 = applyDecay(sine(523, 0.12), 0.15);
      return volume(concat(tone1, tone2), 0.7);
    },
  },
  {
    name: 'Voice Connected',
    filename: 'voice-connected.wav',
    generator: () => {
      // Connection confirmation chord
      const base = applyDecay(sine(523, 0.25), 0.3);
      const third = applyDecay(sine(659, 0.25), 0.3);
      const fifth = applyDecay(sine(784, 0.25), 0.3);
      return mix(volume(base, 0.4), volume(third, 0.3), volume(fifth, 0.3));
    },
  },
  {
    name: 'Reaction Added',
    filename: 'reaction-add.wav',
    generator: () => {
      // Quick pop
      const pop = applyDecay(sine(1318, 0.06), 0.06);
      return volume(pop, 0.7);
    },
  },
  {
    name: 'Thread Reply',
    filename: 'thread-reply.wav',
    generator: () => {
      // Soft muted ping
      const tone = applyDecay(triangle(880, 0.12), 0.12);
      return volume(tone, 0.6);
    },
  },
  {
    name: 'Upload Complete',
    filename: 'upload-complete.wav',
    generator: () => {
      // Success chime
      const tone1 = applyDecay(sine(659, 0.08), 0.1);
      const tone2 = applyDecay(sine(784, 0.08), 0.1);
      const tone3 = applyDecay(sine(1046, 0.15), 0.2);
      return concat(tone1, tone2, tone3);
    },
  },
  {
    name: 'Error',
    filename: 'error.wav',
    generator: () => {
      // Gentle warning tone - two low notes
      const tone1 = applyDecay(sine(392, 0.1), 0.12);
      const gap = silence(0.05);
      const tone2 = applyDecay(sine(349, 0.15), 0.18);
      return volume(concat(tone1, gap, tone2), 0.8);
    },
  },
];

/**
 * Convert Float32Array to WAV buffer
 */
function createWavBuffer(samples: Float32Array): Buffer {
  const numChannels = 1;
  const bytesPerSample = BIT_DEPTH / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = SAMPLE_RATE * blockAlign;
  const dataSize = samples.length * bytesPerSample;
  const bufferSize = 44 + dataSize;

  const buffer = Buffer.alloc(bufferSize);
  let offset = 0;

  // RIFF header
  buffer.write('RIFF', offset); offset += 4;
  buffer.writeUInt32LE(bufferSize - 8, offset); offset += 4;
  buffer.write('WAVE', offset); offset += 4;

  // fmt chunk
  buffer.write('fmt ', offset); offset += 4;
  buffer.writeUInt32LE(16, offset); offset += 4; // chunk size
  buffer.writeUInt16LE(1, offset); offset += 2; // PCM format
  buffer.writeUInt16LE(numChannels, offset); offset += 2;
  buffer.writeUInt32LE(SAMPLE_RATE, offset); offset += 4;
  buffer.writeUInt32LE(byteRate, offset); offset += 4;
  buffer.writeUInt16LE(blockAlign, offset); offset += 2;
  buffer.writeUInt16LE(BIT_DEPTH, offset); offset += 2;

  // data chunk
  buffer.write('data', offset); offset += 4;
  buffer.writeUInt32LE(dataSize, offset); offset += 4;

  // Write samples
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]));
    const intSample = Math.floor(sample * 32767);
    buffer.writeInt16LE(intSample, offset);
    offset += 2;
  }

  return buffer;
}

/**
 * Main function
 */
async function main() {
  const outputDir = join(__dirname, '..', 'apps', 'web', 'public', 'sounds');

  // Ensure output directory exists
  if (!existsSync(outputDir)) {
    mkdirSync(outputDir, { recursive: true });
  }

  console.log('Generating notification sounds...\n');

  for (const sound of SOUNDS) {
    const samples = sound.generator();

    // Apply master volume (normalize to -3dB)
    const maxAmp = Math.max(...samples.map(Math.abs));
    const targetAmp = 0.707; // -3dB
    if (maxAmp > 0) {
      const scale = targetAmp / maxAmp;
      for (let i = 0; i < samples.length; i++) {
        samples[i] *= scale;
      }
    }

    // Create WAV buffer
    const wavBuffer = createWavBuffer(samples);

    // Write file
    const filePath = join(outputDir, sound.filename);
    writeFileSync(filePath, wavBuffer);

    const duration = (samples.length / SAMPLE_RATE * 1000).toFixed(0);
    const size = (wavBuffer.length / 1024).toFixed(1);
    console.log(`  ${sound.name.padEnd(20)} ${sound.filename.padEnd(25)} ${duration}ms  ${size}KB`);
  }

  console.log(`\nGenerated ${SOUNDS.length} sounds in ${outputDir}`);
  console.log('\nNote: WAV files generated. For production, consider converting to MP3:');
  console.log('  for f in apps/web/public/sounds/*.wav; do');
  console.log('    ffmpeg -i "$f" -codec:a libmp3lame -qscale:a 2 "${f%.wav}.mp3"');
  console.log('  done');
}

main().catch(console.error);
