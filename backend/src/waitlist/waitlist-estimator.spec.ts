import { ConflictException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  assertValidWaitlistTransition,
  estimateWaitlistWaitTime,
  parseWaitlistNotesMetadata,
  serializeWaitlistNotesMetadata,
} from './waitlist-estimator.js';

describe('waitlist-estimator', () => {
  it('يفرض انتقالات دورة حياة قائمة الانتظار ويمنع تعديل السجلات المغلقة', () => {
    expect(() =>
      assertValidWaitlistTransition('waiting', 'notified'),
    ).not.toThrow();
    expect(() =>
      assertValidWaitlistTransition('notified', 'seated'),
    ).not.toThrow();
    expect(() =>
      assertValidWaitlistTransition('seated', 'cancelled'),
    ).toThrow(ConflictException);
    expect(() =>
      assertValidWaitlistTransition('cancelled', 'seated'),
    ).toThrow(ConflictException);
  });

  it('يقدّر وقت الانتظار بدقة وفق توفر الطاولات وعدد المجموعات المتقدمة ومتوسط الإشغال', () => {
    const immediate = estimateWaitlistWaitTime({
      partiesAhead: 0,
      partySize: 4,
      matchingAvailableTables: 2,
      matchingCleaningTables: 0,
      totalMatchingActiveTables: 5,
      historicalAvgTurnMinutes: 45,
    });
    expect(immediate.estimatedWaitMinutes).toBe(5);

    const cleaning = estimateWaitlistWaitTime({
      partiesAhead: 0,
      partySize: 4,
      matchingAvailableTables: 0,
      matchingCleaningTables: 1,
      totalMatchingActiveTables: 5,
      historicalAvgTurnMinutes: 45,
    });
    expect(cleaning.estimatedWaitMinutes).toBe(10);

    const busySmall = estimateWaitlistWaitTime({
      partiesAhead: 4,
      partySize: 4,
      matchingAvailableTables: 0,
      matchingCleaningTables: 0,
      totalMatchingActiveTables: 2,
      historicalAvgTurnMinutes: 60,
    });
    const busyLarge = estimateWaitlistWaitTime({
      partiesAhead: 4,
      partySize: 8,
      matchingAvailableTables: 0,
      matchingCleaningTables: 0,
      totalMatchingActiveTables: 2,
      historicalAvgTurnMinutes: 60,
    });
    expect(busySmall.estimatedWaitMinutes).toBeGreaterThan(20);
    expect(busyLarge.estimatedWaitMinutes).toBeGreaterThan(
      busySmall.estimatedWaitMinutes,
    );
  });

  it('يُرمّز ويفك ترميز بيانات الضيف والأولوية الاستثنائية وملاحظات الانتظار بنظافة', () => {
    const raw = serializeWaitlistNotesMetadata({
      notes: 'يفضّل كرسي أطفال',
      meta: {
        isGuest: true,
        name: 'ندى الحسن',
        phone: '+963955778899',
        preferredArea: 'الركن الهادئ',
        priorityLevel: 1,
        priorityReason: 'ذوي احتياجات خاصة',
        outcome: null,
      },
    });
    const parsed = parseWaitlistNotesMetadata(raw);
    expect(parsed.notes).toBe('يفضّل كرسي أطفال');
    expect(parsed.meta.isGuest).toBe(true);
    expect(parsed.meta.priorityLevel).toBe(1);
    expect(parsed.meta.priorityReason).toBe('ذوي احتياجات خاصة');
    expect(parsed.meta.preferredArea).toBe('الركن الهادئ');
  });
});
