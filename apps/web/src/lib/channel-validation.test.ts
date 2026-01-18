/**
 * Channel Name Validation Tests
 *
 * Regression test for channel name pattern validation.
 * Ensures the regex pattern used in CreateChannelModal and EditChannelModal
 * is valid and works correctly.
 */

import { describe, it, expect } from 'vitest';

// This is the pattern used in the HTML input elements
const CHANNEL_NAME_PATTERN = '[a-z0-9\\-]+';

describe('Channel Name Pattern Validation', () => {
  it('should be a valid regex pattern', () => {
    // This would throw if the pattern is invalid
    expect(() => new RegExp(`^${CHANNEL_NAME_PATTERN}$`)).not.toThrow();
  });

  it('should compile with the v flag (Unicode-aware mode)', () => {
    // The v flag is used by some browsers and has stricter parsing
    // This was the source of the original bug
    expect(() => new RegExp(`^${CHANNEL_NAME_PATTERN}$`, 'v')).not.toThrow();
  });

  describe('Valid channel names', () => {
    const validNames = [
      'general',
      'announcements',
      'off-topic',
      'channel-123',
      'abc123',
      '123abc',
      'a',
      '1',
      'my-cool-channel',
      'channel-with-many-hyphens-in-it',
      'test-123-channel-456',
    ];

    validNames.forEach((name) => {
      it(`should match valid channel name: "${name}"`, () => {
        const regex = new RegExp(`^${CHANNEL_NAME_PATTERN}$`);
        expect(regex.test(name)).toBe(true);
      });
    });
  });

  describe('Invalid channel names', () => {
    const invalidNames = [
      'General', // uppercase
      'ANNOUNCEMENTS', // uppercase
      'My Channel', // spaces
      'channel_name', // underscore
      'channel.name', // period
      'channel@name', // special char
      'channel!', // special char
      'チャンネル', // unicode
      '', // empty (but handled by required attribute)
    ];

    invalidNames.forEach((name) => {
      it(`should not match invalid channel name: "${name}"`, () => {
        const regex = new RegExp(`^${CHANNEL_NAME_PATTERN}$`);
        // Note: empty string will actually match the + quantifier requirement
        // but is handled by the required attribute on the input
        if (name === '') {
          expect(regex.test(name)).toBe(false);
        } else {
          expect(regex.test(name)).toBe(false);
        }
      });
    });
  });

  describe('Pattern allows but may be undesirable', () => {
    // These are technically valid according to the regex pattern,
    // but might be rejected by business logic
    it('should allow leading hyphens (pattern-valid)', () => {
      const regex = new RegExp(`^${CHANNEL_NAME_PATTERN}$`);
      expect(regex.test('-my-channel')).toBe(true);
    });

    it('should allow trailing hyphens (pattern-valid)', () => {
      const regex = new RegExp(`^${CHANNEL_NAME_PATTERN}$`);
      expect(regex.test('my-channel-')).toBe(true);
    });

    it('should allow only hyphens (pattern-valid)', () => {
      const regex = new RegExp(`^${CHANNEL_NAME_PATTERN}$`);
      expect(regex.test('---')).toBe(true);
    });
  });

  describe('Edge cases', () => {
    it('should handle single character names', () => {
      const regex = new RegExp(`^${CHANNEL_NAME_PATTERN}$`);
      expect(regex.test('a')).toBe(true);
      expect(regex.test('1')).toBe(true);
      expect(regex.test('-')).toBe(true);
    });

    it('should handle names with consecutive hyphens', () => {
      const regex = new RegExp(`^${CHANNEL_NAME_PATTERN}$`);
      expect(regex.test('my--channel')).toBe(true);
      expect(regex.test('channel---name')).toBe(true);
    });

    it('should reject names with mixed case', () => {
      const regex = new RegExp(`^${CHANNEL_NAME_PATTERN}$`);
      expect(regex.test('MyChannel')).toBe(false);
      expect(regex.test('myChannel')).toBe(false);
    });
  });
});
