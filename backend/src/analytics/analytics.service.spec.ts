import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/configuration.js';
import type { AnalyticsRepository } from './analytics.repository.js';
import { AnalyticsService } from './analytics.service.js';

function makeConfig() {
  return {
    get: vi.fn((key: string) => {
      if (key === 'restaurant.timezone') return 'Asia/Damascus';
      if (key === 'billing.currencyCode') return 'SYP';
      return undefined;
    }),
  } as unknown as ConfigService<AppConfig, true>;
}

describe('AnalyticsService', () => {
  it('يحسب حدود الفترة والفترة السابقة المساوية بدقة منطقة المطعم الزمنية', () => {
    const service = new AnalyticsService(
      {} as AnalyticsRepository,
      makeConfig(),
    );

    const range = service.resolveRange({
      startDate: '2026-12-10',
      endDate: '2026-12-19',
    });

    expect(range.daysCount).toBe(10);
    expect(range.prevStartDate).toBe('2026-11-30');
    expect(range.prevEndDate).toBe('2026-12-09');
    expect(range.startIso).toBe('2026-12-09T21:00:00.000Z');
    expect(range.endExclusiveIso).toBe('2026-12-19T21:00:00.000Z');
  });

  it('يرفض نطاق تاريخ معكوس أو يتجاوز 366 يوماً', () => {
    const service = new AnalyticsService(
      {} as AnalyticsRepository,
      makeConfig(),
    );

    expect(() =>
      service.resolveRange({
        startDate: '2026-12-20',
        endDate: '2026-12-10',
      }),
    ).toThrow(BadRequestException);

    expect(() =>
      service.resolveRange({
        startDate: '2025-01-01',
        endDate: '2026-12-19',
      }),
    ).toThrow(BadRequestException);
  });
});
