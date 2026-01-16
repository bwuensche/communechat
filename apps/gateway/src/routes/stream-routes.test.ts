// Stream routes tests (F014)
// Tests for REST API endpoints including rate limiting

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Hono } from 'hono';
import { streamRoutes } from './stream-routes';

// Mock dependencies
vi.mock('@commune/db', () => ({
  db: {
    query: {
      users: {
        findFirst: vi.fn(),
      },
    },
  },
  users: {},
}));

vi.mock('../lib/redis', () => ({
  checkRateLimitGeneric: vi.fn(),
  RATE_LIMITS: {
    streamStart: { maxAttempts: 5, windowSeconds: 60 },
    streamJoin: { maxAttempts: 10, windowSeconds: 60 },
    streamChat: { maxAttempts: 30, windowSeconds: 60 },
  },
}));

vi.mock('../services/stream-service', () => ({
  startStream: vi.fn(),
  endStream: vi.fn(),
  getStream: vi.fn(),
  joinStream: vi.fn(),
  leaveStream: vi.fn(),
  getStreamViewers: vi.fn(),
  sendStreamChat: vi.fn(),
  getStreamChat: vi.fn(),
}));

vi.mock('../middleware/auth-middleware', () => ({
  authMiddleware: vi.fn((c, next) => {
    c.set('userId', 'test-user-id');
    return next();
  }),
}));

import { db } from '@commune/db';
import { checkRateLimitGeneric, RATE_LIMITS } from '../lib/redis';
import * as streamService from '../services/stream-service';

describe('Stream Routes', () => {
  let app: Hono;

  beforeEach(() => {
    vi.clearAllMocks();
    app = new Hono();
    app.route('/api/v1', streamRoutes);
  });

  describe('POST /api/v1/voice/:channelId/stream/start', () => {
    it('should return 429 when rate limited', async () => {
      vi.mocked(checkRateLimitGeneric).mockResolvedValue({
        allowed: false,
        remaining: 0,
        resetIn: 45,
      });

      const response = await app.request('/api/v1/voice/channel1/stream/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Test Stream', quality: '1080p30' }),
      });

      expect(response.status).toBe(429);
      const body = (await response.json()) as { code: string; resetIn: number };
      expect(body.code).toBe('RATE_LIMIT_EXCEEDED');
      expect(body.resetIn).toBe(45);
    });

    it('should return 404 when user not found', async () => {
      vi.mocked(checkRateLimitGeneric).mockResolvedValue({
        allowed: true,
        remaining: 4,
        resetIn: 60,
      });
      (db.query.users.findFirst as any).mockResolvedValue(null);

      const response = await app.request('/api/v1/voice/channel1/stream/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Test Stream' }),
      });

      expect(response.status).toBe(404);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe('NOT_FOUND');
    });

    it('should start stream successfully', async () => {
      vi.mocked(checkRateLimitGeneric).mockResolvedValue({
        allowed: true,
        remaining: 4,
        resetIn: 60,
      });
      (db.query.users.findFirst as any).mockResolvedValue({
        id: 'test-user-id',
        username: 'testuser',
        displayName: 'Test User',
      });
      vi.mocked(streamService.startStream).mockResolvedValue({
        ok: true,
        value: {
          channelId: 'channel1',
          streamerId: 'test-user-id',
          streamerUsername: 'Test User',
          title: 'Test Stream',
          quality: '1080p30',
          startedAt: new Date(),
          viewerCount: 0,
        },
      });

      const response = await app.request('/api/v1/voice/channel1/stream/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Test Stream', quality: '1080p30' }),
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as { stream: { channelId: string; title: string } };
      expect(body.stream.channelId).toBe('channel1');
      expect(body.stream.title).toBe('Test Stream');
    });

    it('should return 409 when another user is streaming', async () => {
      vi.mocked(checkRateLimitGeneric).mockResolvedValue({
        allowed: true,
        remaining: 4,
        resetIn: 60,
      });
      (db.query.users.findFirst as any).mockResolvedValue({
        id: 'test-user-id',
        username: 'testuser',
        displayName: 'Test User',
      });
      vi.mocked(streamService.startStream).mockResolvedValue({
        ok: false,
        error: { code: 'ALREADY_STREAMING', message: 'Another user is streaming' },
      });

      const response = await app.request('/api/v1/voice/channel1/stream/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Test Stream' }),
      });

      expect(response.status).toBe(409);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body.code).toBe('ALREADY_STREAMING');
    });
  });

  describe('POST /api/v1/voice/:channelId/stream/join', () => {
    it('should return 429 when rate limited', async () => {
      vi.mocked(checkRateLimitGeneric).mockResolvedValue({
        allowed: false,
        remaining: 0,
        resetIn: 30,
      });

      const response = await app.request('/api/v1/voice/channel1/stream/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });

      expect(response.status).toBe(429);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body.code).toBe('RATE_LIMIT_EXCEEDED');
    });

    it('should join stream successfully', async () => {
      vi.mocked(checkRateLimitGeneric).mockResolvedValue({
        allowed: true,
        remaining: 9,
        resetIn: 60,
      });
      (db.query.users.findFirst as any).mockResolvedValue({
        id: 'test-user-id',
        username: 'testuser',
        displayName: 'Test User',
        avatarUrl: null,
      });
      vi.mocked(streamService.joinStream).mockResolvedValue({
        ok: true,
        value: {
          stream: {
            channelId: 'channel1',
            streamerId: 'streamer-id',
            streamerUsername: 'Streamer',
            title: 'Test Stream',
            quality: '1080p30',
            startedAt: new Date(),
            viewerCount: 1,
          },
          viewers: [{
            userId: 'test-user-id',
            username: 'Test User',
            avatarUrl: null,
            joinedAt: new Date(),
          }],
          chat: [],
        },
      });

      const response = await app.request('/api/v1/voice/channel1/stream/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as { stream: { channelId: string }; viewers: unknown[] };
      expect(body.stream.channelId).toBe('channel1');
      expect(body.viewers).toHaveLength(1);
    });
  });

  describe('POST /api/v1/voice/:channelId/stream/chat', () => {
    it('should return 429 when rate limited', async () => {
      vi.mocked(checkRateLimitGeneric).mockResolvedValue({
        allowed: false,
        remaining: 0,
        resetIn: 15,
      });

      const response = await app.request('/api/v1/voice/channel1/stream/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: 'Hello stream!' }),
      });

      expect(response.status).toBe(429);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body.code).toBe('RATE_LIMIT_EXCEEDED');
      expect(body.message).toContain('Slow down');
    });

    it('should send chat message successfully', async () => {
      vi.mocked(checkRateLimitGeneric).mockResolvedValue({
        allowed: true,
        remaining: 29,
        resetIn: 60,
      });
      (db.query.users.findFirst as any).mockResolvedValue({
        id: 'test-user-id',
        username: 'testuser',
        displayName: 'Test User',
        avatarUrl: null,
      });
      vi.mocked(streamService.sendStreamChat).mockResolvedValue({
        ok: true,
        value: {
          id: 'msg-123',
          channelId: 'channel1',
          authorId: 'test-user-id',
          authorUsername: 'Test User',
          authorAvatarUrl: null,
          content: 'Hello stream!',
          createdAt: new Date(),
        },
      });

      const response = await app.request('/api/v1/voice/channel1/stream/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: 'Hello stream!' }),
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as { message: { content: string } };
      expect(body.message.content).toBe('Hello stream!');
    });

    it('should return 404 when no stream exists', async () => {
      vi.mocked(checkRateLimitGeneric).mockResolvedValue({
        allowed: true,
        remaining: 29,
        resetIn: 60,
      });
      (db.query.users.findFirst as any).mockResolvedValue({
        id: 'test-user-id',
        username: 'testuser',
        displayName: 'Test User',
        avatarUrl: null,
      });
      vi.mocked(streamService.sendStreamChat).mockResolvedValue({
        ok: false,
        error: { code: 'NO_STREAM', message: 'No active stream' },
      });

      const response = await app.request('/api/v1/voice/channel1/stream/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: 'Hello!' }),
      });

      expect(response.status).toBe(404);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body.code).toBe('NO_STREAM');
    });
  });

  describe('POST /api/v1/voice/:channelId/stream/end', () => {
    it('should end stream successfully', async () => {
      vi.mocked(streamService.endStream).mockResolvedValue({
        ok: true,
        value: undefined,
      });

      const response = await app.request('/api/v1/voice/channel1/stream/end', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body.success).toBe(true);
    });

    it('should return 404 when no stream to end', async () => {
      vi.mocked(streamService.endStream).mockResolvedValue({
        ok: false,
        error: { code: 'NO_STREAM', message: 'No active stream' },
      });

      const response = await app.request('/api/v1/voice/channel1/stream/end', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });

      expect(response.status).toBe(404);
    });
  });

  describe('GET /api/v1/voice/:channelId/stream', () => {
    it('should return stream info', async () => {
      vi.mocked(streamService.getStream).mockResolvedValue({
        ok: true,
        value: {
          channelId: 'channel1',
          streamerId: 'streamer-id',
          streamerUsername: 'Streamer',
          title: 'Active Stream',
          quality: '1080p30',
          startedAt: new Date(),
          viewerCount: 5,
        },
      });

      const response = await app.request('/api/v1/voice/channel1/stream', {
        method: 'GET',
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as { stream: { title: string; viewerCount: number } };
      expect(body.stream.title).toBe('Active Stream');
      expect(body.stream.viewerCount).toBe(5);
    });

    it('should return null when no stream', async () => {
      vi.mocked(streamService.getStream).mockResolvedValue({
        ok: true,
        value: null,
      });

      const response = await app.request('/api/v1/voice/channel1/stream', {
        method: 'GET',
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body.stream).toBeNull();
    });
  });
});
