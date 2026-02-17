/**
 * ActivityTimeline Utility Function Tests
 */

import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import {
  getTimeGroup,
  groupEventsByTime,
  formatTime,
  formatFullDate,
  ActivityEvent,
} from "./ActivityTimeline";

describe("getTimeGroup", () => {
  beforeEach(() => {
    // Mock the current date to a fixed point in time
    // January 15, 2026 at 12:00:00
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-15T12:00:00"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should return "Today" for dates today', () => {
    const today = new Date("2026-01-15T10:00:00");
    expect(getTimeGroup(today)).toBe("Today");
  });

  it('should return "Today" for date at midnight today', () => {
    const todayMidnight = new Date("2026-01-15T00:00:00");
    expect(getTimeGroup(todayMidnight)).toBe("Today");
  });

  it('should return "Yesterday" for dates yesterday', () => {
    const yesterday = new Date("2026-01-14T15:00:00");
    expect(getTimeGroup(yesterday)).toBe("Yesterday");
  });

  it('should return "This Week" for dates within 7 days', () => {
    const thisWeek = new Date("2026-01-10T12:00:00");
    expect(getTimeGroup(thisWeek)).toBe("This Week");
  });

  it('should return "This Month" for dates within 30 days', () => {
    const thisMonth = new Date("2025-12-20T12:00:00");
    expect(getTimeGroup(thisMonth)).toBe("This Month");
  });

  it('should return "Older" for dates more than 30 days ago', () => {
    const older = new Date("2025-11-01T12:00:00");
    expect(getTimeGroup(older)).toBe("Older");
  });
});

describe("groupEventsByTime", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-15T12:00:00"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const createEvent = (id: string, timestamp: string): ActivityEvent => ({
    id,
    type: "message_sent",
    timestamp,
    title: `Event ${id}`,
  });

  it("should group events by time period", () => {
    const events: ActivityEvent[] = [
      createEvent("1", "2026-01-15T10:00:00"), // Today
      createEvent("2", "2026-01-14T10:00:00"), // Yesterday
      createEvent("3", "2026-01-10T10:00:00"), // This Week
    ];

    const groups = groupEventsByTime(events);

    expect(groups.length).toBe(3);
    expect(groups[0]!.label).toBe("Today");
    expect(groups[0]!.events.length).toBe(1);
    expect(groups[1]!.label).toBe("Yesterday");
    expect(groups[1]!.events.length).toBe(1);
    expect(groups[2]!.label).toBe("This Week");
    expect(groups[2]!.events.length).toBe(1);
  });

  it("should maintain group order: Today, Yesterday, This Week, This Month, Older", () => {
    const events: ActivityEvent[] = [
      createEvent("1", "2025-11-01T10:00:00"), // Older
      createEvent("2", "2026-01-15T10:00:00"), // Today
      createEvent("3", "2026-01-14T10:00:00"), // Yesterday
    ];

    const groups = groupEventsByTime(events);

    expect(groups.map((g) => g.label)).toEqual(["Today", "Yesterday", "Older"]);
  });

  it("should handle empty events array", () => {
    const groups = groupEventsByTime([]);
    expect(groups).toEqual([]);
  });

  it("should handle Date objects as timestamps", () => {
    const events: ActivityEvent[] = [
      {
        id: "1",
        type: "message_sent",
        timestamp: new Date("2026-01-15T10:00:00"),
        title: "Event 1",
      },
    ];

    const groups = groupEventsByTime(events);

    expect(groups.length).toBe(1);
    expect(groups[0]!.label).toBe("Today");
  });

  it("should include multiple events in the same group", () => {
    const events: ActivityEvent[] = [
      createEvent("1", "2026-01-15T10:00:00"),
      createEvent("2", "2026-01-15T11:00:00"),
      createEvent("3", "2026-01-15T09:00:00"),
    ];

    const groups = groupEventsByTime(events);

    expect(groups.length).toBe(1);
    expect(groups[0]!.label).toBe("Today");
    expect(groups[0]!.events.length).toBe(3);
  });

  it("should not include empty groups", () => {
    const events: ActivityEvent[] = [
      createEvent("1", "2026-01-15T10:00:00"), // Today
      createEvent("2", "2025-11-01T10:00:00"), // Older (skip yesterday, this week, this month)
    ];

    const groups = groupEventsByTime(events);

    expect(groups.length).toBe(2);
    expect(groups.map((g) => g.label)).toEqual(["Today", "Older"]);
  });
});

describe("formatTime", () => {
  it("should format time in 12-hour format", () => {
    const date = new Date("2026-01-15T14:30:00");
    const formatted = formatTime(date);
    expect(formatted).toMatch(/2:30\s?PM/i);
  });

  it("should handle midnight", () => {
    const date = new Date("2026-01-15T00:00:00");
    const formatted = formatTime(date);
    expect(formatted).toMatch(/12:00\s?AM/i);
  });

  it("should handle noon", () => {
    const date = new Date("2026-01-15T12:00:00");
    const formatted = formatTime(date);
    expect(formatted).toMatch(/12:00\s?PM/i);
  });
});

describe("formatFullDate", () => {
  it("should include weekday, month, day, and time", () => {
    const date = new Date("2026-01-15T14:30:00");
    const formatted = formatFullDate(date);

    // Should contain weekday abbreviation
    expect(formatted).toMatch(/Thu|Wed/);
    // Should contain month
    expect(formatted).toMatch(/Jan/);
    // Should contain day
    expect(formatted).toMatch(/15/);
    // Should contain time
    expect(formatted).toMatch(/2:30/);
  });
});
