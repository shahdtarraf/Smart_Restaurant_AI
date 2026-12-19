import { describe, expect, it } from 'vitest';
import { historicalBalancesQuerySchema } from './inventory.schemas.js';
import {
  nextUtcDateString,
  normalizeAsOfBoundary,
  orderSameTimestampMovementsChronologically,
  type LedgerChainNode,
} from './ledger-history.helper.js';

describe('Inventory Ledger History Precision & Tie-Breaking Helper', () => {
  it('يحسب اليوم التالي بدقة عبر حدود الأشهر والسنوات والسنوات الكبيسة (UTC)', () => {
    expect(nextUtcDateString('2026-12-31')).toBe('2027-01-01');
    expect(nextUtcDateString('2024-02-28')).toBe('2024-02-29');
    expect(nextUtcDateString('2024-02-29')).toBe('2024-03-01');
    expect(nextUtcDateString('2026-02-28')).toBe('2026-03-01');
  });

  it('يتعامل مع حدود التاريخ والوقت بدقة الميكروثانية دون تضخيم زائف للطوابع الزمنية', () => {
    const defaultNow = normalizeAsOfBoundary(undefined);
    expect(defaultNow.useServerNow).toBe(true);
    expect(defaultNow.sqlBoundaryIso).toBeNull();

    // تاريخ يومي: يستخدم حداً علوياً مفتوحاً نصفياً < اليوم التالي 00:00:00.000000Z لتغطية كامل اليوم
    const dateOnly = normalizeAsOfBoundary('2026-12-19');
    expect(dateOnly.useServerNow).toBe(false);
    expect(dateOnly.isExclusiveUpperBound).toBe(true);
    expect(dateOnly.sqlBoundaryIso).toBe('2026-12-20T00:00:00.000000Z');
    expect(dateOnly.displayAsOfIso).toBe('2026-12-19T23:59:59.999999Z');

    // طابع زمني بدقة الميكروثانية: يُحفظ حرفياً دون تعديل أو بتر
    const exactMicros = normalizeAsOfBoundary('2026-12-19T10:15:30.123456Z');
    expect(exactMicros.useServerNow).toBe(false);
    expect(exactMicros.isExclusiveUpperBound).toBe(false);
    expect(exactMicros.sqlBoundaryIso).toBe('2026-12-19T10:15:30.123456Z');
    expect(exactMicros.displayAsOfIso).toBe('2026-12-19T10:15:30.123456Z');

    // طابع زمني بدقة الثانية أو الملي ثانية: يبقى دقيقاً تماماً دون إضافة 999 ميكروثانية
    const exactSecond = normalizeAsOfBoundary('2026-12-19T10:15:30Z');
    expect(exactSecond.isExclusiveUpperBound).toBe(false);
    expect(exactSecond.sqlBoundaryIso).toBe('2026-12-19T10:15:30Z');

    // التأكد من قبول Joi لطوابع الميكروثانية ISO-8601 دون بترها عند التفعيل convert: true
    const joiResult = historicalBalancesQuerySchema.validate(
      { asOf: '2026-12-19T10:15:30.123456Z' },
      { convert: true },
    );
    expect(joiResult.error).toBeUndefined();
    expect(joiResult.value.asOf).toBe('2026-12-19T10:15:30.123456Z');
  });

  it('يرتّب الحركات المتزامنة ذات التوقيت المتطابق عبر سلسلة الأرصدة الدفترية حتى مع معرّفات UUID عشوائية معكوسة', () => {
    // 3 حركات بنفس الميكروثانية: 0 -> 50 -> 45 -> 43 مع UUIDs معكوسة تماماً
    const tied: LedgerChainNode[] = [
      {
        id: '00000000-0000-4000-8000-000000000001',
        onHandBefore: 45,
        onHandAfter: 43,
        reservedBefore: 0,
        reservedAfter: 0,
      },
      {
        id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
        onHandBefore: 0,
        onHandAfter: 50,
        reservedBefore: 0,
        reservedAfter: 0,
      },
      {
        id: '88888888-8888-4888-8888-888888888888',
        onHandBefore: 50,
        onHandAfter: 45,
        reservedBefore: 0,
        reservedAfter: 0,
      },
    ];

    const chronological = orderSameTimestampMovementsChronologically(tied);
    expect(chronological.map((n) => [n.onHandBefore, n.onHandAfter])).toEqual([
      [0, 50],
      [50, 45],
      [45, 43],
    ]);
  });

  it('يعالج الدورات المتماثلة (مثل +5 ثم -5) والحجوزات المتتالية بنفس الميكروثانية بدقة باستخدام الرصيد المرجعي السابق', () => {
    // الرصيد السابق قبل هذه الميكروثانية كان (onHand=50, reserved=0)
    // حدثت: حجز 10 (50,0 -> 50,10)، ثم تحرير 10 (50,10 -> 50,0)
    const tiedCycle: LedgerChainNode[] = [
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        onHandBefore: 50,
        onHandAfter: 50,
        reservedBefore: 10,
        reservedAfter: 0,
        ctid: '(0,2)',
      },
      {
        id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
        onHandBefore: 50,
        onHandAfter: 50,
        reservedBefore: 0,
        reservedAfter: 10,
        ctid: '(0,1)',
      },
    ];

    const chronological = orderSameTimestampMovementsChronologically(
      tiedCycle,
      { onHand: 50, reserved: 0 },
    );
    expect(
      chronological.map((n) => [n.reservedBefore, n.reservedAfter]),
    ).toEqual([
      [0, 10],
      [10, 0],
    ]);
  });
});
