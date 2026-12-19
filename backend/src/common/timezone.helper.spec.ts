import { describe, expect, it } from 'vitest';
import {
  getRestaurantDateString,
  getRestaurantDayBoundsUtc,
  getRestaurantTimeString,
  resolveReservationTimeWindow,
  restaurantLocalToUtcDate,
} from './timezone.helper.js';

describe('timezone.helper', () => {
  it('يحوّل التاريخ والوقت المحليين في منطقة المطعم Asia/Damascus (UTC+3) إلى UTC بدقة', () => {
    const utc = restaurantLocalToUtcDate('2026-12-20', '20:30', 'Asia/Damascus');
    expect(utc.toISOString()).toBe('2026-12-20T17:30:00.000Z');
    expect(getRestaurantDateString(utc, 'Asia/Damascus')).toBe('2026-12-20');
    expect(getRestaurantTimeString(utc, 'Asia/Damascus')).toBe('20:30');
  });

  it('يدعم الحجوزات العابرة لمنتصف الليل بدقة دون خلل في حدود اليوم', () => {
    const win = resolveReservationTimeWindow({
      reservationDate: '2026-12-20',
      startTime: '23:00',
      durationMinutes: 120,
      defaultDurationMinutes: 90,
      minDurationMinutes: 30,
      maxDurationMinutes: 240,
      timeZone: 'Asia/Damascus',
    });

    expect(win.reservedFromIso).toBe('2026-12-20T20:00:00.000Z');
    expect(win.reservedUntilIso).toBe('2026-12-20T22:00:00.000Z');
    expect(win.localDate).toBe('2026-12-20');
    expect(win.localStartTime).toBe('23:00');
    expect(win.localEndTime).toBe('01:00');
    expect(win.crossesMidnight).toBe(true);
    expect(win.durationMinutes).toBe(120);
  });

  it('يحسب حدود اليوم نصف المفتوحة [start, nextDayStart) بدقة لمنطقة المطعم', () => {
    const bounds = getRestaurantDayBoundsUtc('2026-12-20', 'Asia/Damascus');
    expect(bounds.startIso).toBe('2026-12-19T21:00:00.000Z');
    expect(bounds.endExclusiveIso).toBe('2026-12-20T21:00:00.000Z');
  });

  it('يرفض التواريخ غير الصالحة والمدد الخارجة عن الحدود', () => {
    expect(() =>
      restaurantLocalToUtcDate('2026-02-30', '18:00', 'Asia/Damascus'),
    ).toThrow();
    expect(() =>
      resolveReservationTimeWindow({
        reservationDate: '2026-12-20',
        startTime: '18:00',
        durationMinutes: 10,
        defaultDurationMinutes: 90,
        minDurationMinutes: 30,
        maxDurationMinutes: 240,
        timeZone: 'Asia/Damascus',
      }),
    ).toThrow(/INVALID_DURATION/);
  });
});
