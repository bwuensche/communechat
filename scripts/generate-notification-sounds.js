"use strict";
/**
 * Procedural Notification Sound Generator (F027, F028)
 *
 * Generates notification sounds and visual effect sounds using pure audio synthesis.
 * Outputs WAV files that can be used directly or converted to MP3.
 *
 * Usage:
 *   bun run scripts/generate-notification-sounds.ts
 *
 * Output:
 *   apps/web/public/sounds/*.wav (or *.mp3 if ffmpeg available)
 */
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __generator = (this && this.__generator) || function (thisArg, body) {
    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g = Object.create((typeof Iterator === "function" ? Iterator : Object).prototype);
    return g.next = verb(0), g["throw"] = verb(1), g["return"] = verb(2), typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
    function verb(n) { return function (v) { return step([n, v]); }; }
    function step(op) {
        if (f) throw new TypeError("Generator is already executing.");
        while (g && (g = 0, op[0] && (_ = 0)), _) try {
            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
            if (y = 0, t) op = [op[0] & 2, t.value];
            switch (op[0]) {
                case 0: case 1: t = op; break;
                case 4: _.label++; return { value: op[1], done: false };
                case 5: _.label++; y = op[1]; op = [0]; continue;
                case 7: op = _.ops.pop(); _.trys.pop(); continue;
                default:
                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
                    if (t[2]) _.ops.pop();
                    _.trys.pop(); continue;
            }
            op = body.call(thisArg, _);
        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
    }
};
var __spreadArray = (this && this.__spreadArray) || function (to, from, pack) {
    if (pack || arguments.length === 2) for (var i = 0, l = from.length, ar; i < l; i++) {
        if (ar || !(i in from)) {
            if (!ar) ar = Array.prototype.slice.call(from, 0, i);
            ar[i] = from[i];
        }
    }
    return to.concat(ar || Array.prototype.slice.call(from));
};
Object.defineProperty(exports, "__esModule", { value: true });
var fs_1 = require("fs");
var path_1 = require("path");
// Audio parameters
var SAMPLE_RATE = 44100;
var BIT_DEPTH = 16;
/**
 * Generate a sine wave
 */
function sine(frequency, duration, sampleRate) {
    if (sampleRate === void 0) { sampleRate = SAMPLE_RATE; }
    var samples = Math.floor(duration * sampleRate);
    var buffer = new Float32Array(samples);
    for (var i = 0; i < samples; i++) {
        buffer[i] = Math.sin(2 * Math.PI * frequency * i / sampleRate);
    }
    return buffer;
}
/**
 * Generate a triangle wave
 */
function triangle(frequency, duration, sampleRate) {
    if (sampleRate === void 0) { sampleRate = SAMPLE_RATE; }
    var samples = Math.floor(duration * sampleRate);
    var buffer = new Float32Array(samples);
    var period = sampleRate / frequency;
    for (var i = 0; i < samples; i++) {
        var phase = (i % period) / period;
        buffer[i] = phase < 0.5 ? 4 * phase - 1 : 3 - 4 * phase;
    }
    return buffer;
}
/**
 * Apply exponential decay envelope
 */
function applyDecay(buffer, decayTime) {
    var samples = buffer.length;
    var decaySamples = decayTime * SAMPLE_RATE;
    for (var i = 0; i < samples; i++) {
        var envelope = Math.exp(-3 * i / decaySamples);
        buffer[i] *= envelope;
    }
    return buffer;
}
/**
 * Apply attack-decay envelope
 */
function applyADEnvelope(buffer, attack, decay) {
    var samples = buffer.length;
    var attackSamples = attack * SAMPLE_RATE;
    var decaySamples = decay * SAMPLE_RATE;
    for (var i = 0; i < samples; i++) {
        var envelope = void 0;
        if (i < attackSamples) {
            envelope = i / attackSamples;
        }
        else {
            var decayPhase = (i - attackSamples) / decaySamples;
            envelope = Math.exp(-3 * decayPhase);
        }
        buffer[i] *= envelope;
    }
    return buffer;
}
/**
 * Mix multiple buffers together
 */
function mix() {
    var buffers = [];
    for (var _i = 0; _i < arguments.length; _i++) {
        buffers[_i] = arguments[_i];
    }
    var maxLength = Math.max.apply(Math, buffers.map(function (b) { return b.length; }));
    var result = new Float32Array(maxLength);
    for (var _a = 0, buffers_1 = buffers; _a < buffers_1.length; _a++) {
        var buffer = buffers_1[_a];
        for (var i = 0; i < buffer.length; i++) {
            result[i] += buffer[i];
        }
    }
    // Normalize
    var maxAmp = Math.max.apply(Math, result.map(Math.abs));
    if (maxAmp > 0) {
        for (var i = 0; i < result.length; i++) {
            result[i] /= maxAmp;
        }
    }
    return result;
}
/**
 * Concatenate buffers in sequence
 */
function concat() {
    var buffers = [];
    for (var _i = 0; _i < arguments.length; _i++) {
        buffers[_i] = arguments[_i];
    }
    var totalLength = buffers.reduce(function (sum, b) { return sum + b.length; }, 0);
    var result = new Float32Array(totalLength);
    var offset = 0;
    for (var _a = 0, buffers_2 = buffers; _a < buffers_2.length; _a++) {
        var buffer = buffers_2[_a];
        result.set(buffer, offset);
        offset += buffer.length;
    }
    return result;
}
/**
 * Add silence
 */
function silence(duration) {
    return new Float32Array(Math.floor(duration * SAMPLE_RATE));
}
/**
 * Apply volume
 */
function volume(buffer, vol) {
    var result = new Float32Array(buffer.length);
    for (var i = 0; i < buffer.length; i++) {
        result[i] = buffer[i] * vol;
    }
    return result;
}
/**
 * Create a frequency sweep
 */
function sweep(startFreq, endFreq, duration) {
    var samples = Math.floor(duration * SAMPLE_RATE);
    var buffer = new Float32Array(samples);
    for (var i = 0; i < samples; i++) {
        var t = i / samples;
        var freq = startFreq + (endFreq - startFreq) * t;
        buffer[i] = Math.sin(2 * Math.PI * freq * i / SAMPLE_RATE);
    }
    return buffer;
}
/**
 * Generate white noise
 */
function noise(duration) {
    var samples = Math.floor(duration * SAMPLE_RATE);
    var buffer = new Float32Array(samples);
    for (var i = 0; i < samples; i++) {
        buffer[i] = Math.random() * 2 - 1;
    }
    return buffer;
}
/**
 * Apply bandpass filter (simple approximation)
 */
function bandpass(buffer, lowFreq, highFreq) {
    var result = new Float32Array(buffer.length);
    var lowCutoff = lowFreq / SAMPLE_RATE;
    var highCutoff = highFreq / SAMPLE_RATE;
    // Simple moving average for low-pass, then subtract for band-pass effect
    var lowPassWindow = Math.floor(1 / highCutoff);
    var highPassWindow = Math.floor(1 / lowCutoff);
    // Low-pass first
    for (var i = 0; i < buffer.length; i++) {
        var sum = 0;
        var windowSize = Math.min(lowPassWindow, i + 1, buffer.length - i);
        for (var j = 0; j < windowSize; j++) {
            if (i - j >= 0)
                sum += buffer[i - j];
        }
        result[i] = sum / windowSize;
    }
    // Simple high-pass by subtracting smoothed version
    var temp = new Float32Array(result.length);
    for (var i = 0; i < result.length; i++) {
        var sum = 0;
        var windowSize = Math.min(highPassWindow, i + 1, result.length - i);
        for (var j = 0; j < windowSize; j++) {
            if (i - j >= 0)
                sum += result[i - j];
        }
        temp[i] = result[i] - sum / windowSize;
    }
    return temp;
}
/**
 * Delay a buffer (add leading silence)
 */
function delay(buffer, delayTime) {
    var delaySamples = Math.floor(delayTime * SAMPLE_RATE);
    var result = new Float32Array(buffer.length + delaySamples);
    result.set(buffer, delaySamples);
    return result;
}
/**
 * Create a pitched burst (short tone with envelope)
 */
function burst(frequency, duration, attack) {
    if (attack === void 0) { attack = 0.005; }
    var tone = sine(frequency, duration);
    return applyADEnvelope(tone, attack, duration - attack);
}
// Sound generators
var SOUNDS = [
    {
        name: 'Message Sent',
        filename: 'message-send.wav',
        generator: function () {
            // Short ascending chime
            var tone1 = applyDecay(sine(880, 0.08), 0.08);
            var tone2 = applyDecay(sine(1174, 0.1), 0.1);
            return concat(tone1, tone2);
        },
    },
    {
        name: 'Message Received',
        filename: 'message-receive.wav',
        generator: function () {
            // Soft notification ping
            var tone = applyDecay(sine(1046, 0.15), 0.15);
            return volume(tone, 0.8);
        },
    },
    {
        name: 'Mention',
        filename: 'mention.wav',
        generator: function () {
            // Distinct two-tone alert
            var tone1 = applyDecay(sine(784, 0.1), 0.1);
            var gap = silence(0.03);
            var tone2 = applyDecay(sine(1046, 0.15), 0.15);
            return concat(tone1, gap, tone2);
        },
    },
    {
        name: 'DM Received',
        filename: 'dm-receive.wav',
        generator: function () {
            // Friendly double-tap
            var tone1 = applyDecay(sine(659, 0.08), 0.08);
            var gap = silence(0.05);
            var tone2 = applyDecay(sine(784, 0.12), 0.12);
            return concat(tone1, gap, tone2);
        },
    },
    {
        name: 'Voice Join',
        filename: 'voice-join.wav',
        generator: function () {
            // Welcoming ascending tone
            var tone1 = applyDecay(sine(523, 0.08), 0.1);
            var tone2 = applyDecay(sine(659, 0.08), 0.1);
            var tone3 = applyDecay(sine(784, 0.15), 0.2);
            return concat(tone1, tone2, tone3);
        },
    },
    {
        name: 'Voice Leave',
        filename: 'voice-leave.wav',
        generator: function () {
            // Subtle descending tone
            var tone1 = applyDecay(sine(659, 0.08), 0.1);
            var tone2 = applyDecay(sine(523, 0.12), 0.15);
            return volume(concat(tone1, tone2), 0.7);
        },
    },
    {
        name: 'Voice Connected',
        filename: 'voice-connected.wav',
        generator: function () {
            // Connection confirmation chord
            var base = applyDecay(sine(523, 0.25), 0.3);
            var third = applyDecay(sine(659, 0.25), 0.3);
            var fifth = applyDecay(sine(784, 0.25), 0.3);
            return mix(volume(base, 0.4), volume(third, 0.3), volume(fifth, 0.3));
        },
    },
    {
        name: 'Reaction Added',
        filename: 'reaction-add.wav',
        generator: function () {
            // Quick pop
            var pop = applyDecay(sine(1318, 0.06), 0.06);
            return volume(pop, 0.7);
        },
    },
    {
        name: 'Thread Reply',
        filename: 'thread-reply.wav',
        generator: function () {
            // Soft muted ping
            var tone = applyDecay(triangle(880, 0.12), 0.12);
            return volume(tone, 0.6);
        },
    },
    {
        name: 'Upload Complete',
        filename: 'upload-complete.wav',
        generator: function () {
            // Success chime
            var tone1 = applyDecay(sine(659, 0.08), 0.1);
            var tone2 = applyDecay(sine(784, 0.08), 0.1);
            var tone3 = applyDecay(sine(1046, 0.15), 0.2);
            return concat(tone1, tone2, tone3);
        },
    },
    {
        name: 'Error',
        filename: 'error.wav',
        generator: function () {
            // Gentle warning tone - two low notes
            var tone1 = applyDecay(sine(392, 0.1), 0.12);
            var gap = silence(0.05);
            var tone2 = applyDecay(sine(349, 0.15), 0.18);
            return volume(concat(tone1, gap, tone2), 0.8);
        },
    },
    // ===============================
    // Visual Effect Sounds (F028)
    // ===============================
    {
        name: 'Effect: Fireworks',
        filename: 'effect-fireworks.wav',
        generator: function () {
            // Launch whistle + explosion burst + crackle tail
            var whistle = applyDecay(sweep(400, 1200, 0.15), 0.15);
            // Explosion - layered noise bursts
            var explosion1 = applyDecay(bandpass(noise(0.1), 200, 2000), 0.1);
            var explosion2 = applyDecay(bandpass(noise(0.08), 400, 3000), 0.08);
            // Crackle - multiple small bursts
            var crackle1 = delay(applyDecay(bandpass(noise(0.03), 1000, 4000), 0.03), 0.02);
            var crackle2 = delay(applyDecay(bandpass(noise(0.025), 1200, 5000), 0.025), 0.05);
            var crackle3 = delay(applyDecay(bandpass(noise(0.02), 1500, 6000), 0.02), 0.08);
            var launchPhase = volume(whistle, 0.4);
            var explosionPhase = delay(mix(volume(explosion1, 0.7), volume(explosion2, 0.5)), 0.12);
            var cracklePhase = delay(mix(volume(crackle1, 0.3), volume(crackle2, 0.25), volume(crackle3, 0.2)), 0.18);
            return mix(launchPhase, explosionPhase, cracklePhase);
        },
    },
    {
        name: 'Effect: Hearts',
        filename: 'effect-hearts.wav',
        generator: function () {
            // Soft, warm ascending chime with shimmer
            var base = applyADEnvelope(sine(523, 0.3), 0.02, 0.3); // C5
            var third = applyADEnvelope(sine(659, 0.25), 0.03, 0.25); // E5
            var fifth = applyADEnvelope(sine(784, 0.2), 0.04, 0.2); // G5
            // Add subtle shimmer (high frequency modulation)
            var shimmer = applyDecay(sine(2093, 0.15), 0.2); // C7
            return mix(volume(base, 0.35), volume(delay(third, 0.05), 0.3), volume(delay(fifth, 0.1), 0.25), volume(delay(shimmer, 0.08), 0.1));
        },
    },
    {
        name: 'Effect: Thumbs Up',
        filename: 'effect-thumbsup.wav',
        generator: function () {
            // Satisfying click/pop with subtle confirmation tone
            var click = applyDecay(bandpass(noise(0.015), 2000, 8000), 0.015);
            var pop = applyDecay(sine(880, 0.05), 0.05);
            var confirm = applyADEnvelope(sine(1046, 0.08), 0.01, 0.08);
            return mix(volume(click, 0.5), volume(pop, 0.4), volume(delay(confirm, 0.03), 0.3));
        },
    },
    {
        name: 'Effect: Confetti',
        filename: 'effect-confetti.wav',
        generator: function () {
            // Party horn fanfare
            var horn1 = applyADEnvelope(triangle(392, 0.15), 0.01, 0.15); // G4
            var horn2 = applyADEnvelope(triangle(494, 0.15), 0.01, 0.15); // B4
            var horn3 = applyADEnvelope(triangle(587, 0.2), 0.01, 0.2); // D5
            // Add some noise texture for party horn buzz
            var buzz = applyDecay(bandpass(noise(0.1), 300, 1500), 0.1);
            // Sparkle overtones
            var sparkle1 = delay(applyDecay(sine(1568, 0.08), 0.1), 0.15); // G6
            var sparkle2 = delay(applyDecay(sine(1976, 0.06), 0.08), 0.18); // B6
            return mix(volume(horn1, 0.3), volume(delay(horn2, 0.03), 0.3), volume(delay(horn3, 0.06), 0.35), volume(buzz, 0.15), volume(sparkle1, 0.15), volume(sparkle2, 0.1));
        },
    },
    {
        name: 'Effect: Spaghetti Monster',
        filename: 'effect-spaghetti.wav',
        generator: function () {
            // Silly wobble sound - frequency modulated tones
            var samples = Math.floor(0.4 * SAMPLE_RATE);
            var wobble = new Float32Array(samples);
            // Create wobbling tone with changing frequency
            for (var i = 0; i < samples; i++) {
                var t = i / SAMPLE_RATE;
                // Base frequency wobbles between 200-400 Hz
                var wobbleFreq = 8; // 8 Hz wobble rate
                var freq = 300 + 100 * Math.sin(2 * Math.PI * wobbleFreq * t);
                wobble[i] = Math.sin(2 * Math.PI * freq * t) * 0.5;
                // Add harmonic for character
                wobble[i] += Math.sin(2 * Math.PI * freq * 1.5 * t) * 0.3;
            }
            var wobbleSound = applyADEnvelope(wobble, 0.02, 0.4);
            // Boing sound
            var boing = sweep(600, 200, 0.15);
            var boingEnv = applyADEnvelope(boing, 0.01, 0.15);
            // Splat
            var splat = applyDecay(bandpass(noise(0.08), 200, 1000), 0.08);
            return mix(volume(wobbleSound, 0.5), volume(delay(boingEnv, 0.1), 0.35), volume(delay(splat, 0.25), 0.25));
        },
    },
    {
        name: 'Effect: Sparkles',
        filename: 'effect-sparkles.wav',
        generator: function () {
            // Multiple twinkling chimes at different times and pitches
            var chimes = [];
            // High frequency sparkle tones
            var frequencies = [2093, 2349, 2637, 2794, 3136, 3520]; // C7-A7
            var timings = [0, 0.04, 0.08, 0.12, 0.18, 0.25];
            for (var i = 0; i < frequencies.length; i++) {
                var chime = applyDecay(sine(frequencies[i], 0.1), 0.12);
                var delayedChime = delay(volume(chime, 0.2 + Math.random() * 0.15), timings[i]);
                chimes.push(delayedChime);
            }
            // Add soft base tone for warmth
            var warmth = applyADEnvelope(sine(1046, 0.25), 0.02, 0.25);
            return mix.apply(void 0, __spreadArray(__spreadArray([], chimes, false), [volume(warmth, 0.2)], false));
        },
    },
];
/**
 * Convert Float32Array to WAV buffer
 */
function createWavBuffer(samples) {
    var numChannels = 1;
    var bytesPerSample = BIT_DEPTH / 8;
    var blockAlign = numChannels * bytesPerSample;
    var byteRate = SAMPLE_RATE * blockAlign;
    var dataSize = samples.length * bytesPerSample;
    var bufferSize = 44 + dataSize;
    var buffer = Buffer.alloc(bufferSize);
    var offset = 0;
    // RIFF header
    buffer.write('RIFF', offset);
    offset += 4;
    buffer.writeUInt32LE(bufferSize - 8, offset);
    offset += 4;
    buffer.write('WAVE', offset);
    offset += 4;
    // fmt chunk
    buffer.write('fmt ', offset);
    offset += 4;
    buffer.writeUInt32LE(16, offset);
    offset += 4; // chunk size
    buffer.writeUInt16LE(1, offset);
    offset += 2; // PCM format
    buffer.writeUInt16LE(numChannels, offset);
    offset += 2;
    buffer.writeUInt32LE(SAMPLE_RATE, offset);
    offset += 4;
    buffer.writeUInt32LE(byteRate, offset);
    offset += 4;
    buffer.writeUInt16LE(blockAlign, offset);
    offset += 2;
    buffer.writeUInt16LE(BIT_DEPTH, offset);
    offset += 2;
    // data chunk
    buffer.write('data', offset);
    offset += 4;
    buffer.writeUInt32LE(dataSize, offset);
    offset += 4;
    // Write samples
    for (var i = 0; i < samples.length; i++) {
        var sample = Math.max(-1, Math.min(1, samples[i]));
        var intSample = Math.floor(sample * 32767);
        buffer.writeInt16LE(intSample, offset);
        offset += 2;
    }
    return buffer;
}
/**
 * Main function
 */
function main() {
    return __awaiter(this, void 0, void 0, function () {
        var outputDir, _i, SOUNDS_1, sound, samples, maxAmp, targetAmp, scale, i, wavBuffer, filePath, duration, size;
        return __generator(this, function (_a) {
            outputDir = (0, path_1.join)(__dirname, '..', 'apps', 'web', 'public', 'sounds');
            // Ensure output directory exists
            if (!(0, fs_1.existsSync)(outputDir)) {
                (0, fs_1.mkdirSync)(outputDir, { recursive: true });
            }
            console.log('Generating notification sounds...\n');
            for (_i = 0, SOUNDS_1 = SOUNDS; _i < SOUNDS_1.length; _i++) {
                sound = SOUNDS_1[_i];
                samples = sound.generator();
                maxAmp = Math.max.apply(Math, samples.map(Math.abs));
                targetAmp = 0.707;
                if (maxAmp > 0) {
                    scale = targetAmp / maxAmp;
                    for (i = 0; i < samples.length; i++) {
                        samples[i] *= scale;
                    }
                }
                wavBuffer = createWavBuffer(samples);
                filePath = (0, path_1.join)(outputDir, sound.filename);
                (0, fs_1.writeFileSync)(filePath, wavBuffer);
                duration = (samples.length / SAMPLE_RATE * 1000).toFixed(0);
                size = (wavBuffer.length / 1024).toFixed(1);
                console.log("  ".concat(sound.name.padEnd(20), " ").concat(sound.filename.padEnd(25), " ").concat(duration, "ms  ").concat(size, "KB"));
            }
            console.log("\nGenerated ".concat(SOUNDS.length, " sounds in ").concat(outputDir));
            console.log('\nNote: WAV files generated. For production, consider converting to MP3:');
            console.log('  for f in apps/web/public/sounds/*.wav; do');
            console.log('    ffmpeg -i "$f" -codec:a libmp3lame -qscale:a 2 "${f%.wav}.mp3"');
            console.log('  done');
            return [2 /*return*/];
        });
    });
}
main().catch(console.error);
