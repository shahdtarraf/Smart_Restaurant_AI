import { ConflictException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  assertGracePeriodElapsedForNoShow,
  assertValidReservationTransition,
  canTransitionReservationStatus,
  parseReservationSpecialRequests,
  serializeReservationSpecialRequests,
} from './reservations-state-machine.js';

describe('reservations-state-machine', () => {
  it('يسمح بالانتقالات القانونية ويرفض الانتقالات غير الصالحة في دورة حياة الحجز', () => {
    expect(canTransitionReservationStatus('pending', 'confirmed')).toBe(true);
    expect(canTransitionReservationStatus('pending', 'cancelled')).toBe(true);
    expect(canTransitionReservationStatus('confirmed', 'seated')).toBe(true);
    expect(canTransitionReservationStatus('seated', 'completed')).toBe(true);
    expect(canTransitionReservationStatus('confirmed', 'no_show')).toBe(true);

    expect(() =>
      assertValidReservationTransition('cancelled', 'seated'),
    ).toThrow(ConflictException);
    expect(() =>
      assertValidReservationTransition('completed', 'cancelled'),
    ).toThrow(ConflictException);
    expect(() =>
      assertValidReservationTransition('pending', 'completed'),
    ).toThrow(ConflictException);
    expect(() =>
      assertValidReservationTransition('no_show', 'confirmed'),
    ).toThrow(ConflictException);
  });

  it('يمنع تسجيل عدم الحضور (No-Show) قبل انقضاء فترة السماح ويسمح به بعد انقضائها', () => {
    const startIso = '2026-12-20T18:00:00.000Z';
    const beforeGrace = Date.parse('2026-12-20T18:10:00.000Z');
    const afterGrace = Date.parse('2026-12-20T18:16:00.000Z');

    expect(() =>
      assertGracePeriodElapsedForNoShow({
        reservedFromIso: startIso,
        gracePeriodMinutes: 15,
        serverNowMs: beforeGrace,
      }),
    ).toThrow(ConflictException);

    expect(() =>
      assertGracePeriodElapsedForNoShow({
        reservedFromIso: startIso,
        gracePeriodMinutes: 15,
        serverNowMs: afterGrace,
      }),
    ).not.toThrow();
  });

  it('يُرمّز ويفك ترميز بيانات الضيف غير المسجل والملاحظات دون خلطها بالطلبات الخاصة', () => {
    const encoded = serializeReservationSpecialRequests({
      specialRequests: 'طاولة هادئة بعيدة عن المدخل',
      meta: {
        isGuest: true,
        name: 'طارق العلي',
        phone: '+963944112233',
        email: 'TAREK@EXAMPLE.COM',
        notes: 'حجز هاتفي مؤكد',
      },
    });

    const parsed = parseReservationSpecialRequests(encoded);
    expect(parsed.specialRequests).toBe('طاولة هادئة بعيدة عن المدخل');
    expect(parsed.meta).toEqual({
      isGuest: true,
      name: 'طارق العلي',
      phone: '+963944112233',
      email: 'tarek@example.com',
      notes: 'حجز هاتفي مؤكد',
    });
  });
});
