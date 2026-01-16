/**
 * UserAvatar Utility Function Tests
 */

import { describe, it, expect } from 'vitest';
import { generateAvatarColor, getInitials } from './UserAvatar';

describe('generateAvatarColor', () => {
  it('should return a valid HSL color string', () => {
    const color = generateAvatarColor('user-123');
    expect(color).toMatch(/^hsl\(\d{1,3}, 65%, 45%\)$/);
  });

  it('should generate consistent color for the same userId', () => {
    const color1 = generateAvatarColor('user-abc');
    const color2 = generateAvatarColor('user-abc');
    expect(color1).toBe(color2);
  });

  it('should generate different colors for different userIds', () => {
    const color1 = generateAvatarColor('user-123');
    const color2 = generateAvatarColor('user-456');
    expect(color1).not.toBe(color2);
  });

  it('should handle empty string', () => {
    const color = generateAvatarColor('');
    expect(color).toMatch(/^hsl\(\d{1,3}, 65%, 45%\)$/);
  });

  it('should handle special characters', () => {
    const color = generateAvatarColor('user@example.com');
    expect(color).toMatch(/^hsl\(\d{1,3}, 65%, 45%\)$/);
  });

  it('should handle unicode characters', () => {
    const color = generateAvatarColor('用户123');
    expect(color).toMatch(/^hsl\(\d{1,3}, 65%, 45%\)$/);
  });

  it('should generate hue in valid range (0-360)', () => {
    // Test multiple user IDs to ensure hue is always valid
    const testIds = ['a', 'z', '123', 'very-long-user-id-string', '!@#$%'];
    testIds.forEach((id) => {
      const color = generateAvatarColor(id);
      const match = color.match(/hsl\((\d+),/);
      expect(match).not.toBeNull();
      const hue = parseInt(match![1]!, 10);
      expect(hue).toBeGreaterThanOrEqual(0);
      expect(hue).toBeLessThan(360);
    });
  });
});

describe('getInitials', () => {
  it('should return single initial for single word name', () => {
    expect(getInitials('John')).toBe('J');
  });

  it('should return first and last initials for two word name', () => {
    expect(getInitials('John Doe')).toBe('JD');
  });

  it('should return first and last initials for multi-word name', () => {
    expect(getInitials('John William Doe')).toBe('JD');
  });

  it('should handle lowercase names', () => {
    expect(getInitials('john doe')).toBe('JD');
  });

  it('should return "?" for empty string', () => {
    expect(getInitials('')).toBe('?');
  });

  it('should return "?" for whitespace-only string', () => {
    expect(getInitials('   ')).toBe('?');
  });

  it('should handle extra whitespace between words', () => {
    expect(getInitials('John    Doe')).toBe('JD');
  });

  it('should handle leading and trailing whitespace', () => {
    expect(getInitials('  John Doe  ')).toBe('JD');
  });

  it('should handle single character name', () => {
    expect(getInitials('J')).toBe('J');
  });

  it('should handle names with numbers', () => {
    expect(getInitials('User 123')).toBe('U1');
  });

  it('should handle special characters as first character', () => {
    expect(getInitials('@username')).toBe('@');
  });
});
