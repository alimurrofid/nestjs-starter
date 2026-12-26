import { describe, expect, it } from 'vitest';
import {
  formatDateInTimeZone,
  isValidTimeZone,
  startOfNextDayInTimeZone,
  zonedDateTimeToUtc,
} from './time-zone.js';

describe('time-zone utilities', () => {
  it('validates IANA time zone identifiers', () => {
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone('Asia/Jakarta')).toBe(true);
    expect(isValidTimeZone('Invalid/Zone')).toBe(false);
  });

  it('formats dates in the configured business time zone', () => {
    const instant = new Date('2026-01-15T18:30:00.000Z');
    expect(formatDateInTimeZone(instant, 'UTC')).toBe('2026-01-15');
    expect(formatDateInTimeZone(instant, 'Asia/Jakarta')).toBe('2026-01-16');
  });

  it('converts local wall-clock date/time and next-day start to UTC instants', () => {
    expect(
      zonedDateTimeToUtc(
        { year: 2026, month: 12, day: 1, hour: 0, minute: 0, second: 0 },
        'Asia/Jakarta',
      ).toISOString(),
    ).toBe('2026-11-30T17:00:00.000Z');
    expect(
      startOfNextDayInTimeZone(2026, 12, 1, 'Asia/Jakarta').toISOString(),
    ).toBe('2026-12-01T17:00:00.000Z');
    expect(
      zonedDateTimeToUtc(
        { year: 2026, month: 12, day: 1, hour: 10, minute: 30, second: 0 },
        'Asia/Jakarta',
      ).toISOString(),
    ).toBe('2026-12-01T03:30:00.000Z');
  });
});
