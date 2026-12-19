import { describe, expect, it } from 'vitest';
import {
  addUtcDays,
  runStatisticalTimeSeriesForecast,
  type DailySeriesObservation,
} from './forecasting.engine.js';

describe('forecasting.engine (Statistical Forecasting & Data Sufficiency)', () => {
  it('يرفض إنتاج توقعات مضللة عند نقص البيانات (< 7 أيام فعلية)', () => {
    const obs: DailySeriesObservation[] = [
      { date: '2026-12-01', value: 1200 },
      { date: '2026-12-02', value: 1400 },
      { date: '2026-12-03', value: 1100 },
    ];

    const res = runStatisticalTimeSeriesForecast({
      observations: obs,
      horizonDays: 7,
      referenceEndDate: '2026-12-03',
    });

    expect(res.dataSufficiency).toBe('insufficient');
    expect(res.forecastAvailable).toBe(false);
    expect(res.totalForecastValue).toBeNull();
    expect(res.points).toHaveLength(0);
    expect(res.errorMetrics).toBeNull();
  });

  it('يستخدم التمهيد الأسي البسيط (limited) عند توفر 7 إلى 13 يوماً فعلياً ويحسب أخطاء حقيقية', () => {
    const obs: DailySeriesObservation[] = [];
    for (let i = 0; i < 10; i++) {
      obs.push({
        date: addUtcDays('2026-12-01', i),
        value: 1000 + i * 20,
      });
    }

    const res = runStatisticalTimeSeriesForecast({
      observations: obs,
      horizonDays: 5,
      referenceEndDate: '2026-12-10',
    });

    expect(res.dataSufficiency).toBe('limited');
    expect(res.forecastAvailable).toBe(true);
    expect(res.modelUsed).toBe('simple_exponential_smoothing');
    expect(res.points).toHaveLength(5);
    expect(res.errorMetrics).not.toBeNull();
    expect(res.errorMetrics!.holdoutSampleSize).toBeGreaterThan(0);
    expect(res.errorMetrics!.mae).toBeGreaterThan(0);
    expect(res.totalForecastValue).toBeGreaterThan(5000);
  });

  it('يستخدم نموذج موسمية أيام الأسبوع (sufficient) عند توفر 14 يوماً فأكثر ويلتقط ذروة نهاية الأسبوع', () => {
    const obs: DailySeriesObservation[] = [];
    // 28 يوماً مع مضاعفة مبيعات يوم الجمعة (day 5) والسبت (day 6)
    for (let i = 0; i < 28; i++) {
      const date = addUtcDays('2026-11-01', i);
      const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
      const value = dow === 5 || dow === 6 ? 2400 : 1000;
      obs.push({ date, value });
    }

    const res = runStatisticalTimeSeriesForecast({
      observations: obs,
      horizonDays: 7,
      referenceEndDate: '2026-11-28',
    });

    expect(res.dataSufficiency).toBe('sufficient');
    expect(res.forecastAvailable).toBe(true);
    expect(res.modelUsed).toBe('seasonal_exponential_smoothing');
    expect(res.points).toHaveLength(7);

    const fridayForecast = res.points.find((p) => p.dayOfWeek === 5);
    const mondayForecast = res.points.find((p) => p.dayOfWeek === 1);
    expect(fridayForecast).toBeDefined();
    expect(mondayForecast).toBeDefined();
    expect(fridayForecast!.forecastValue).toBeGreaterThan(
      mondayForecast!.forecastValue * 1.4,
    );
    expect(res.points.every((p) => p.lowerBound <= p.forecastValue && p.upperBound >= p.forecastValue)).toBe(true);
  });
});
